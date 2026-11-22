package com.project.limiter.service.impl;

import com.project.limiter.config.IdentityProperties;
import com.project.limiter.model.identity.GuestIdentity;
import com.project.limiter.model.identity.GuestIdentity.TokenAnomaly;
import com.project.limiter.model.identity.RequestTraits;
import com.project.limiter.service.GuestIdentityService;
import com.project.limiter.service.RequestFingerprintService;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Token format v2: {@code v2.<guestId>.<issuedAtEpochSeconds>.<fpTag>.<signature>}, where fpTag binds the token to
 * the client fingerprint it was issued to and signature = base64url(HMAC-SHA256 over everything before it).
 * v1 tokens ({@code v1.<guestId>.<issuedAt>.<signature>}) are still accepted and upgraded to v2.
 *
 * Every presented copy is classified: absent, valid, expired (genuine but old), tampered (well-formed, bad
 * signature) or malformed. Tampering is only reported when the signing secret is configured: with a random
 * per-process secret, tokens from before a restart would otherwise all look forged.
 */
@Slf4j
@Service
public class GuestIdentityServiceImpl implements GuestIdentityService {

    private static final String TENANT = "limitzz-demo";
    private static final Base64.Encoder ENCODER = Base64.getUrlEncoder().withoutPadding();
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Pattern GUEST_ID = Pattern.compile("[0-9a-f]{32}");
    private static final Pattern FP_TAG = Pattern.compile("[0-9a-f]{8}");
    private static final Pattern SIGNATURE = Pattern.compile("[A-Za-z0-9_-]{43}");

    private final IdentityProperties properties;
    private final RequestFingerprintService fingerprintService;
    private final byte[] signingKey;
    private final List<byte[]> verificationKeys;
    private final boolean tamperDetection;

    public GuestIdentityServiceImpl(IdentityProperties properties, RequestFingerprintService fingerprintService) {
        this.properties = properties;
        this.fingerprintService = fingerprintService;
        IdentityProperties.GuestToken config = properties.getGuestToken();
        this.tamperDetection = config.getSecret() != null && !config.getSecret().isBlank();
        if (!tamperDetection) {
            log.warn("LIMITZZ_GUEST_TOKEN_SECRET is not set: using a random per-process secret, so guest tokens are "
                    + "re-issued after every restart (device budgets still apply) and token tampering is not reported");
            this.signingKey = new byte[32];
            RANDOM.nextBytes(this.signingKey);
        } else {
            this.signingKey = config.getSecret().getBytes(StandardCharsets.UTF_8);
        }
        List<byte[]> keys = new ArrayList<>();
        keys.add(signingKey);
        if (config.getPreviousSecret() != null && !config.getPreviousSecret().isBlank()) {
            keys.add(config.getPreviousSecret().getBytes(StandardCharsets.UTF_8));
        }
        this.verificationKeys = List.copyOf(keys);
    }

    private enum State { ABSENT, VALID, EXPIRED, TAMPERED, MALFORMED }

    private record Parsed(State state, String guestId, long issuedAt, String fpTag, boolean currentKey) {
        static Parsed of(State state) {
            return new Parsed(state, null, 0L, null, false);
        }
    }

    @Override
    public GuestIdentity resolve(RequestTraits traits, String cookieToken, String headerToken) {
        String deviceKey = fingerprintService.deviceKey(traits, TENANT);
        String fpTag = fingerprintService.fingerprint(traits, TENANT).substring(0, 8);
        Parsed cookie = parse(cookieToken);
        Parsed header = parse(headerToken);

        TokenAnomaly anomaly = TokenAnomaly.NONE;
        if (tamperDetection) {
            if (cookie.state() == State.TAMPERED || header.state() == State.TAMPERED) {
                anomaly = TokenAnomaly.TAMPERED;
            } else if (cookie.state() == State.MALFORMED || header.state() == State.MALFORMED) {
                anomaly = TokenAnomaly.MALFORMED;
            }
        }
        boolean copiesDisagree = cookie.state() == State.VALID && header.state() == State.VALID
                && !cookie.guestId().equals(header.guestId());

        // The cookie is preferred; the header copy restores identity when cookies were cleared or blocked
        Parsed chosen = cookie.state() == State.VALID ? cookie : header.state() == State.VALID ? header : null;
        String presented = chosen == cookie ? cookieToken : headerToken;
        long now = Instant.now().getEpochSecond();

        if (chosen == null) {
            String guestId = UUID.randomUUID().toString().replace("-", "");
            return new GuestIdentity(guestId, sign(guestId, now, fpTag), true, deviceKey, true, anomaly, false, false);
        }

        boolean foreignDevice = chosen.fpTag() != null && !chosen.fpTag().equals(fpTag);
        // Keep the original binding when re-signing, so a copied token stays recognisable as copied
        String boundTag = chosen.fpTag() != null ? chosen.fpTag() : fpTag;
        boolean rotate = chosen.fpTag() == null
                || !chosen.currentKey()
                || now - chosen.issuedAt() >= properties.getGuestToken().getRotateAfter().getSeconds();
        String token = rotate ? sign(chosen.guestId(), now, boundTag) : presented;
        boolean refreshed = rotate || !token.equals(cookieToken) || !token.equals(headerToken);
        return new GuestIdentity(chosen.guestId(), token, refreshed, deviceKey, false, anomaly, copiesDisagree, foreignDevice);
    }

    private Parsed parse(String raw) {
        if (raw == null || raw.isBlank()) {
            return Parsed.of(State.ABSENT);
        }
        String token = raw.trim();
        if (token.length() > 200) {
            return Parsed.of(State.MALFORMED);
        }
        String[] parts = token.split("\\.");
        String guestId;
        String issued;
        String fpTag;
        String signature;
        if (parts.length == 5 && "v2".equals(parts[0])) {
            guestId = parts[1];
            issued = parts[2];
            fpTag = parts[3];
            signature = parts[4];
            if (!FP_TAG.matcher(fpTag).matches()) {
                return Parsed.of(State.MALFORMED);
            }
        } else if (parts.length == 4 && "v1".equals(parts[0])) {
            guestId = parts[1];
            issued = parts[2];
            fpTag = null;
            signature = parts[3];
        } else {
            return Parsed.of(State.MALFORMED);
        }
        if (!GUEST_ID.matcher(guestId).matches() || !issued.matches("\\d{1,12}")) {
            return Parsed.of(State.MALFORMED);
        }
        if (!SIGNATURE.matcher(signature).matches()) {
            // Right shape up to the signature, but the signature itself was edited
            return Parsed.of(State.TAMPERED);
        }
        long issuedAt = Long.parseLong(issued);
        String signed = token.substring(0, token.lastIndexOf('.'));
        byte[] presentedSignature = signature.getBytes(StandardCharsets.US_ASCII);
        for (int i = 0; i < verificationKeys.size(); i++) {
            byte[] expected = signature(verificationKeys.get(i), signed).getBytes(StandardCharsets.US_ASCII);
            if (MessageDigest.isEqual(expected, presentedSignature)) {
                long age = Instant.now().getEpochSecond() - issuedAt;
                if (age < -300 || age > properties.getGuestToken().getTtl().getSeconds()) {
                    return Parsed.of(State.EXPIRED);
                }
                return new Parsed(State.VALID, guestId, issuedAt, fpTag, i == 0);
            }
        }
        return Parsed.of(State.TAMPERED);
    }

    private String sign(String guestId, long issuedAt, String fpTag) {
        String body = "v2." + guestId + "." + issuedAt + "." + fpTag;
        return body + "." + signature(signingKey, body);
    }

    private static String signature(byte[] key, String body) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            return ENCODER.encodeToString(mac.doFinal(body.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception ex) {
            throw new IllegalStateException("HmacSHA256 unavailable", ex);
        }
    }
}
