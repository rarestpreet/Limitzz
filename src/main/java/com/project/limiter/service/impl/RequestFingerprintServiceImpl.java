package com.project.limiter.service.impl;

import com.project.limiter.config.IdentityProperties;
import com.project.limiter.model.identity.RequestTraits;
import com.project.limiter.service.RequestFingerprintService;
import com.project.limiter.utils.IpBucketUtil;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.HexFormat;

@Slf4j
@Service
public class RequestFingerprintServiceImpl implements RequestFingerprintService {

    private static final String ALGORITHM = "HmacSHA256";

    private final ThreadLocal<Mac> mac;
    private final boolean tlsFingerprintEnabled;

    public RequestFingerprintServiceImpl(IdentityProperties properties) {
        this.tlsFingerprintEnabled = properties.isTlsFingerprintEnabled();
        byte[] secret;
        if (properties.getFingerprintSecret() == null || properties.getFingerprintSecret().isBlank()) {
            log.warn("LIMITZZ_FINGERPRINT_SECRET is not set: using a random per-process secret, so fingerprints and "
                    + "guest device budgets reset on every restart");
            secret = new byte[32];
            new SecureRandom().nextBytes(secret);
        } else {
            secret = properties.getFingerprintSecret().getBytes(StandardCharsets.UTF_8);
        }
        this.mac = ThreadLocal.withInitial(() -> newMac(secret));
    }

    @Override
    public String fingerprint(RequestTraits traits, String tenant) {
        String canonical = String.join("|",
                String.join(",", traits.headerNames()),
                traits.userAgentFamily(),
                traits.accept(),
                traits.acceptLanguage(),
                traits.acceptEncoding(),
                traits.platformHint(),
                traits.protocol() == null ? "" : traits.protocol(),
                // TLS fingerprint identifies the real client library; only trusted when the edge provides it (I8)
                tlsFingerprintEnabled ? traits.tlsFingerprint() : "");
        return hmac("fp|" + tenant + "|" + canonical);
    }

    @Override
    public String deviceKey(RequestTraits traits, String tenant) {
        return hmac("device|" + tenant + "|" + IpBucketUtil.bucket(traits.clientIp()) + "|" + fingerprint(traits, tenant));
    }

    private String hmac(String value) {
        byte[] digest = mac.get().doFinal(value.getBytes(StandardCharsets.UTF_8));
        return HexFormat.of().formatHex(digest, 0, 12);
    }

    private static Mac newMac(byte[] secret) {
        try {
            Mac instance = Mac.getInstance(ALGORITHM);
            instance.init(new SecretKeySpec(secret, ALGORITHM));
            return instance;
        } catch (Exception ex) {
            throw new IllegalStateException("HmacSHA256 unavailable", ex);
        }
    }
}
