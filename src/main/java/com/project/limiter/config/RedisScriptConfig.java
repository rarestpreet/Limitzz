package com.project.limiter.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.ClassPathResource;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.data.redis.core.script.RedisScript;

import java.util.List;

@Configuration
public class RedisScriptConfig {

    @Bean
    public RedisScript<List> anchoredWindowScript() {
        DefaultRedisScript<List> script = new DefaultRedisScript<>();
        script.setLocation(new ClassPathResource("scripts/anchored_window.lua"));
        script.setResultType(List.class);
        return script;
    }

    @Bean
    public RedisScript<List> tokenBucketScript() {
        DefaultRedisScript<List> script = new DefaultRedisScript<>();
        script.setLocation(new ClassPathResource("scripts/token_bucket.lua"));
        script.setResultType(List.class);
        return script;
    }

    @Bean
    public RedisScript<List> apiKeyQuotaScript() {
        DefaultRedisScript<List> script = new DefaultRedisScript<>();
        script.setLocation(new ClassPathResource("scripts/api_key_quota.lua"));
        script.setResultType(List.class);
        return script;
    }

    @Bean
    public RedisScript<Long> incrementScript() {
        DefaultRedisScript<Long> script = new DefaultRedisScript<>();
        script.setLocation(new ClassPathResource("scripts/increment.lua"));
        script.setResultType(Long.class);
        return script;
    }

    @Bean
    public RedisScript<List> windowCountScript() {
        DefaultRedisScript<List> script = new DefaultRedisScript<>();
        script.setLocation(new ClassPathResource("scripts/window_count.lua"));
        script.setResultType(List.class);
        return script;
    }

    @Bean
    public RedisScript<Long> watchMarkScript() {
        DefaultRedisScript<Long> script = new DefaultRedisScript<>();
        script.setLocation(new ClassPathResource("scripts/watch_mark.lua"));
        script.setResultType(Long.class);
        return script;
    }

    @Bean
    public RedisScript<List> firewallCheckScript() {
        DefaultRedisScript<List> script = new DefaultRedisScript<>();
        script.setLocation(new ClassPathResource("scripts/firewall_check.lua"));
        script.setResultType(List.class);
        return script;
    }

    @Bean
    public RedisScript<List> banEscalateScript() {
        DefaultRedisScript<List> script = new DefaultRedisScript<>();
        script.setLocation(new ClassPathResource("scripts/ban_escalate.lua"));
        script.setResultType(List.class);
        return script;
    }

    @Bean
    public RedisScript<List> credentialStuffingScript() {
        DefaultRedisScript<List> script = new DefaultRedisScript<>();
        script.setLocation(new ClassPathResource("scripts/credential_stuffing.lua"));
        script.setResultType(List.class);
        return script;
    }

    @Bean
    public RedisScript<List> enumerationScript() {
        DefaultRedisScript<List> script = new DefaultRedisScript<>();
        script.setLocation(new ClassPathResource("scripts/enumeration.lua"));
        script.setResultType(List.class);
        return script;
    }

    @Bean
    public RedisScript<List> outcomeCountScript() {
        DefaultRedisScript<List> script = new DefaultRedisScript<>();
        script.setLocation(new ClassPathResource("scripts/outcome_count.lua"));
        script.setResultType(List.class);
        return script;
    }

    @Bean
    public RedisScript<List> redZoneRaiseScript() {
        DefaultRedisScript<List> script = new DefaultRedisScript<>();
        script.setLocation(new ClassPathResource("scripts/red_zone_raise.lua"));
        script.setResultType(List.class);
        return script;
    }

    @Bean
    public RedisScript<Long> redZonePinScript() {
        DefaultRedisScript<Long> script = new DefaultRedisScript<>();
        script.setLocation(new ClassPathResource("scripts/red_zone_pin.lua"));
        script.setResultType(Long.class);
        return script;
    }
}
