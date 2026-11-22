package com.project.limiter.algorithm;

import io.lettuce.core.RedisCommandExecutionException;
import io.lettuce.core.RedisFuture;
import io.lettuce.core.RedisNoScriptException;
import io.lettuce.core.ScriptOutputType;
import io.lettuce.core.cluster.api.async.RedisClusterAsyncCommands;
import com.project.limiter.utils.LogThrottle;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.data.redis.RedisSystemException;
import org.springframework.data.redis.core.RedisCallback;
import org.springframework.data.redis.core.RedisTemplate;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.data.redis.serializer.StringRedisSerializer;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/**
 * Executes Lua scripts by SHA (EVALSHA) and sends several scripts back-to-back, so a /v1/check costs one
 * Redis round-trip instead of one per command.
 *
 * Commands are issued asynchronously on the shared, multiplexed Lettuce connection and awaited together:
 * Lettuce writes them without waiting for each reply, which is pipelining without opening a dedicated
 * connection per request (RedisTemplate.executePipelined needs one, which exhausts sockets under load
 * when no pool is configured).
 *
 * Scripts are loaded into Redis at startup. If Redis has lost them (restart, SCRIPT FLUSH), the calls that
 * failed with NOSCRIPT are re-run with EVAL and the full script source, which loads them again.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class RedisScriptRunner {

    private static final StringRedisSerializer STRING = StringRedisSerializer.UTF_8;
    // Matches the Lettuce command timeout configured in RedisConfig
    private static final long REPLY_TIMEOUT_SECONDS = 5L;

    private final RedisTemplate<String, Object> redisTemplate;
    private final List<RedisScript<?>> scripts;

    /** Loads every script bean into Redis so the first requests already hit EVALSHA. */
    @EventListener(ApplicationReadyEvent.class)
    public void preloadScripts() {
        try {
            redisTemplate.execute((RedisCallback<Void>) connection -> {
                for (RedisScript<?> script : scripts) {
                    connection.scriptingCommands().scriptLoad(script.getScriptAsString().getBytes(StandardCharsets.UTF_8));
                }
                return null;
            });
            log.info("Preloaded {} Lua scripts into Redis", scripts.size());
        } catch (Exception ex) {
            // Not fatal: calls fall back to EVAL (which loads the script) on NOSCRIPT
            log.warn("Could not preload Lua scripts into Redis: {}", ex.getMessage());
        }
    }

    /** Runs one script and returns its raw reply. */
    public Object execute(ScriptCall call) {
        return executeAll(List.of(call)).get(0);
    }

    /**
     * Runs all calls in one round-trip, in order, and returns their raw replies (Long for integer replies,
     * List for array replies). Calls are independent: one call's result never feeds another.
     */
    public List<Object> executeAll(List<ScriptCall> calls) {
        return executeAll(calls, calls.size());
    }

    /**
     * Like executeAll, but only the first requiredCount calls may fail the batch. A later (optional) call
     * whose script errors yields null instead, so an optional detector can never take the rate limit down
     * with it. Timeouts and connection errors still fail the whole batch.
     */
    public List<Object> executeAll(List<ScriptCall> calls, int requiredCount) {
        List<Object> results = redisTemplate.execute((RedisCallback<List<Object>>) connection -> {
            Object nativeConnection = connection.getNativeConnection();
            if (!(nativeConnection instanceof RedisClusterAsyncCommands<?, ?> raw)) {
                throw new IllegalStateException("Lettuce async connection required, got " + nativeConnection.getClass());
            }
            @SuppressWarnings("unchecked")
            RedisClusterAsyncCommands<byte[], byte[]> async = (RedisClusterAsyncCommands<byte[], byte[]>) raw;

            List<RedisFuture<Object>> futures = new ArrayList<>(calls.size());
            for (ScriptCall call : calls) {
                futures.add(async.evalsha(call.script().getSha1(), outputType(call), keys(call), args(call)));
            }

            List<Object> replies = new ArrayList<>(calls.size());
            for (int i = 0; i < futures.size(); i++) {
                if (i < requiredCount) {
                    replies.add(await(futures.get(i), async, calls.get(i)));
                } else {
                    replies.add(awaitOptional(futures.get(i), async, calls.get(i)));
                }
            }
            return replies;
        });
        if (results == null) {
            throw new IllegalStateException("No reply from Redis script execution");
        }
        return results;
    }

    private static Object await(RedisFuture<Object> future, RedisClusterAsyncCommands<byte[], byte[]> async, ScriptCall call) {
        try {
            return future.get(REPLY_TIMEOUT_SECONDS, TimeUnit.SECONDS);
        } catch (ExecutionException ex) {
            if (ex.getCause() instanceof RedisNoScriptException) {
                log.info("Reloading Lua script after NOSCRIPT ({})", call.script().getSha1());
                return awaitPlain(async.eval(call.script().getScriptAsString(), outputType(call), keys(call), args(call)));
            }
            throw new RedisSystemException("Redis script failed: " + ex.getCause().getMessage(), ex.getCause());
        } catch (TimeoutException ex) {
            throw new RedisSystemException("Redis script reply timed out after " + REPLY_TIMEOUT_SECONDS + "s", ex);
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new RedisSystemException("Interrupted while waiting for Redis", ex);
        }
    }

    private static Object awaitOptional(RedisFuture<Object> future, RedisClusterAsyncCommands<byte[], byte[]> async, ScriptCall call) {
        try {
            return await(future, async, call);
        } catch (RedisSystemException ex) {
            if (ex.getCause() instanceof RedisCommandExecutionException) {
                if (LogThrottle.shouldLog("optional-script:" + call.script().getSha1(), 60_000L)) {
                    log.warn("Optional Redis script {} failed and was skipped: {}", call.script().getSha1(), ex.getMessage());
                }
                return null;
            }
            throw ex;
        }
    }

    private static Object awaitPlain(RedisFuture<Object> future) {
        try {
            return future.get(REPLY_TIMEOUT_SECONDS, TimeUnit.SECONDS);
        } catch (ExecutionException ex) {
            throw new RedisSystemException("Redis script failed: " + ex.getCause().getMessage(), ex.getCause());
        } catch (TimeoutException ex) {
            throw new RedisSystemException("Redis script reply timed out after " + REPLY_TIMEOUT_SECONDS + "s", ex);
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new RedisSystemException("Interrupted while waiting for Redis", ex);
        }
    }

    private static ScriptOutputType outputType(ScriptCall call) {
        Class<?> resultType = call.script().getResultType();
        return (resultType != null && List.class.isAssignableFrom(resultType)) ? ScriptOutputType.MULTI : ScriptOutputType.INTEGER;
    }

    private static byte[][] keys(ScriptCall call) {
        byte[][] keys = new byte[call.keys().size()][];
        for (int i = 0; i < keys.length; i++) {
            keys[i] = STRING.serialize(call.keys().get(i));
        }
        return keys;
    }

    private static byte[][] args(ScriptCall call) {
        byte[][] args = new byte[call.args().size()][];
        for (int i = 0; i < args.length; i++) {
            args[i] = STRING.serialize(call.args().get(i));
        }
        return args;
    }
}
