package com.project.limiter.service.impl;

import com.project.limiter.config.AbuseProperties;
import com.project.limiter.service.EmailDomainService;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;

import javax.naming.NameNotFoundException;
import javax.naming.NamingException;
import javax.naming.directory.Attribute;
import javax.naming.directory.DirContext;
import javax.naming.directory.InitialDirContext;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.HashSet;
import java.util.Hashtable;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

@Slf4j
@Service
public class EmailDomainServiceImpl implements EmailDomainService {

    private static final Duration CACHE_TTL = Duration.ofHours(1);
    private static final int CACHE_LIMIT = 10_000;

    private record CachedResult(Deliverability value, Instant expiresAt) {
    }

    private final AbuseProperties.Signup config;
    private final Set<String> disposable;
    private final ConcurrentHashMap<String, CachedResult> dnsCache = new ConcurrentHashMap<>();

    public EmailDomainServiceImpl(AbuseProperties properties) {
        this.config = properties.getSignup();
        Set<String> domains = new HashSet<>();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                new ClassPathResource("abuse/disposable-domains.txt").getInputStream(), StandardCharsets.UTF_8))) {
            reader.lines()
                    .map(String::trim)
                    .filter(line -> !line.isEmpty() && !line.startsWith("#"))
                    .map(line -> line.toLowerCase(Locale.ROOT))
                    .forEach(domains::add);
        } catch (Exception ex) {
            log.warn("Could not load the bundled disposable domain list: {}", ex.getMessage());
        }
        config.getExtraDisposableDomains().forEach(d -> domains.add(d.trim().toLowerCase(Locale.ROOT)));
        this.disposable = Set.copyOf(domains);
        log.info("Loaded {} disposable email domains", disposable.size());
    }

    @Override
    public String domainOf(String email) {
        if (email == null) {
            return "";
        }
        int at = email.lastIndexOf('@');
        return at < 0 ? "" : email.substring(at + 1).trim().toLowerCase(Locale.ROOT);
    }

    @Override
    public boolean isDisposable(String domain) {
        if (domain == null || domain.isEmpty()) {
            return false;
        }
        // Also catch subdomains of listed services (x.mailinator.com)
        String candidate = domain;
        while (true) {
            if (disposable.contains(candidate)) {
                return true;
            }
            int dot = candidate.indexOf('.');
            if (dot < 0 || candidate.indexOf('.', dot + 1) < 0) {
                return false;
            }
            candidate = candidate.substring(dot + 1);
        }
    }

    @Override
    public Deliverability deliverability(String domain) {
        if (!config.isMxCheck() || domain == null || domain.isEmpty()) {
            return Deliverability.UNKNOWN;
        }
        CachedResult cached = dnsCache.get(domain);
        if (cached != null && Instant.now().isBefore(cached.expiresAt())) {
            return cached.value();
        }
        Deliverability result = lookup(domain);
        if (result != Deliverability.UNKNOWN) {
            if (dnsCache.size() >= CACHE_LIMIT) {
                dnsCache.clear();
            }
            dnsCache.put(domain, new CachedResult(result, Instant.now().plus(CACHE_TTL)));
        }
        return result;
    }

    private Deliverability lookup(String domain) {
        Hashtable<String, String> env = new Hashtable<>();
        env.put("java.naming.factory.initial", "com.sun.jndi.dns.DnsContextFactory");
        env.put("com.sun.jndi.dns.timeout.initial", String.valueOf(config.getMxTimeout().toMillis()));
        env.put("com.sun.jndi.dns.timeout.retries", "1");
        DirContext context = null;
        try {
            context = new InitialDirContext(env);
            // One record type per query: asking for several at once becomes an ANY query, which many resolvers
            // refuse or answer minimally (RFC 8482)
            Attribute mx = context.getAttributes(domain, new String[]{"MX"}).get("MX");
            if (mx != null && mx.size() > 0) {
                for (int i = 0; i < mx.size(); i++) {
                    String record = String.valueOf(mx.get(i)).trim();
                    // RFC 7505 null MX ("0 ."): the domain explicitly accepts no mail
                    if (!record.endsWith(" .") && !record.equals(".")) {
                        return Deliverability.DELIVERABLE;
                    }
                }
                return Deliverability.UNDELIVERABLE;
            }
            // No MX: mail falls back to the address records (RFC 5321 implicit MX)
            for (String type : new String[]{"A", "AAAA"}) {
                Attribute address = context.getAttributes(domain, new String[]{type}).get(type);
                if (address != null && address.size() > 0) {
                    return Deliverability.DELIVERABLE;
                }
            }
            return Deliverability.UNDELIVERABLE;
        } catch (NameNotFoundException ex) {
            return Deliverability.UNDELIVERABLE;
        } catch (NamingException ex) {
            return Deliverability.UNKNOWN;
        } finally {
            if (context != null) {
                try {
                    context.close();
                } catch (NamingException ignored) {
                    // nothing to release
                }
            }
        }
    }

    @Override
    public String normalize(String email) {
        if (email == null) {
            return "";
        }
        String lower = email.trim().toLowerCase(Locale.ROOT);
        int at = lower.lastIndexOf('@');
        if (at <= 0) {
            return lower;
        }
        String local = lower.substring(0, at);
        String domain = lower.substring(at + 1);
        int plus = local.indexOf('+');
        if (plus >= 0) {
            local = local.substring(0, plus);
        }
        if (domain.equals("gmail.com") || domain.equals("googlemail.com")) {
            local = local.replace(".", "");
            domain = "gmail.com";
        }
        return local + "@" + domain;
    }
}
