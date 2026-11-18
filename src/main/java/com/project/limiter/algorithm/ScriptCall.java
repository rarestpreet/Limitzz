package com.project.limiter.algorithm;

import org.springframework.data.redis.core.script.RedisScript;

import java.util.List;

/**
 * One Lua script invocation (script, keys, arguments), prepared so several can be sent in a single
 * Redis pipeline by RedisScriptRunner.
 */
public record ScriptCall(RedisScript<?> script, List<String> keys, List<String> args) {
}
