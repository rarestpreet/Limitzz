package com.project.limiter.model.identity;

/**
 * Who a demo visitor is, as far as the server can tell, plus what was wrong with the token copies it sent.
 *
 * @param guestId        stable id from the signed guest token
 * @param token          the token to keep using (re-signed when rotated, new when none was valid)
 * @param refreshed      true when {@code token} differs from what the client sent and must be stored again
 * @param deviceKey      IP range + request fingerprint; survives cookie and storage clearing
 * @param newIdentity    true when no valid token was presented and a new guest id was issued
 * @param anomaly        worst problem found in the presented copies (tampered beats malformed)
 * @param copiesDisagree cookie and header copies were both valid but named different guests
 * @param foreignDevice  the token was issued to a different client fingerprint
 */
public record GuestIdentity(
        String guestId,
        String token,
        boolean refreshed,
        String deviceKey,
        boolean newIdentity,
        TokenAnomaly anomaly,
        boolean copiesDisagree,
        boolean foreignDevice) {

    public enum TokenAnomaly {
        NONE,
        /** Well-formed but the signature does not verify: edited or forged. */
        TAMPERED,
        /** Not a token at all (garbage, truncated, fuzzing). */
        MALFORMED
    }
}
