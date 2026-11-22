package com.project.limiter.actuator;

import com.project.limiter.model.enums.WatchSubjectType;
import com.project.limiter.service.WatchlistService;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.actuate.endpoint.annotation.DeleteOperation;
import org.springframework.boot.actuate.endpoint.annotation.Endpoint;
import org.springframework.boot.actuate.endpoint.annotation.ReadOperation;
import org.springframework.boot.actuate.endpoint.annotation.Selector;
import org.springframework.lang.Nullable;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Map;

/**
 * Operator view of the watchlist: GET /actuator/watchlist?limit=100, DELETE /actuator/watchlist/{type}/{subject}.
 * Actuator paths other than /actuator/health are reachable only from the host (Nginx denies them publicly).
 */
@Component
@Endpoint(id = "watchlist")
@RequiredArgsConstructor
public class WatchlistEndpoint {

    private final WatchlistService watchlistService;

    @ReadOperation
    public List<Map<String, Object>> entries(@Nullable Integer limit) {
        return watchlistService.list(limit != null ? limit : 100);
    }

    @DeleteOperation
    public Map<String, Object> remove(@Selector String type, @Selector String subject) {
        boolean removed = watchlistService.remove(WatchSubjectType.valueOf(type.toUpperCase()), subject);
        return Map.of("removed", removed);
    }
}
