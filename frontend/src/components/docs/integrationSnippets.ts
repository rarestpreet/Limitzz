export type DocLanguage = 'node' | 'python' | 'go' | 'java' | 'csharp' | 'php' | 'curl';

export const DOC_LANGUAGES: { id: DocLanguage; label: string; framework: string }[] = [
  { id: 'node', label: 'Node.js', framework: 'Express middleware' },
  { id: 'python', label: 'Python', framework: 'FastAPI dependency' },
  { id: 'go', label: 'Go', framework: 'net/http middleware' },
  { id: 'java', label: 'Java', framework: 'Spring filter' },
  { id: 'csharp', label: 'C#', framework: 'ASP.NET Core middleware' },
  { id: 'php', label: 'PHP', framework: 'cURL helper' },
  { id: 'curl', label: 'cURL', framework: 'Raw HTTP' },
];

/** Integration examples shown on the docs page. `base` is the Limitzz base URL. */
export function integrationSnippet(lang: DocLanguage, base: string): string {
  switch (lang) {
    case 'node':
      return `// Node 18+ (fetch is built in)
const LIMITZZ_URL = "${base}/v1/check";
const LIMITZZ_API_KEY = process.env.LIMITZZ_API_KEY;

// Wrap any route: app.post("/api/orders", limitzz("/api/orders"), handler)
export function limitzz(endpoint) {
  return async (req, res, next) => {
    try {
      const check = await fetch(LIMITZZ_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-Key": LIMITZZ_API_KEY,
        },
        body: JSON.stringify({
          endpoint,                 // must match the policy's endpoint
          userId: req.user?.id,     // if the policy counts per user
          clientIp: req.ip,         // if the policy counts per IP
        }),
        signal: AbortSignal.timeout(500),
      });

      if (check.status === 429) {
        res.set("Retry-After", check.headers.get("Retry-After") ?? "1");
        return res.status(429).json({ error: "Too many requests" });
      }
      return next();
    } catch {
      // Limitzz unreachable or timed out: fail open (or return 503 to fail closed)
      return next();
    }
  };
}
`;

    case 'python':
      return `# pip install fastapi httpx
import os
import httpx
from fastapi import Depends, FastAPI, HTTPException, Request

LIMITZZ_URL = "${base}/v1/check"
client = httpx.AsyncClient(
    timeout=0.5,
    headers={"X-API-Key": os.environ["LIMITZZ_API_KEY"]},
)

def rate_limited(endpoint: str):
    async def guard(request: Request):
        try:
            check = await client.post(LIMITZZ_URL, json={
                "endpoint": endpoint,                      # must match the policy
                "clientIp": request.client.host,
                "userId": request.headers.get("x-user-id"),
            })
        except httpx.HTTPError:
            return  # Limitzz unreachable: fail open

        if check.status_code == 429:
            raise HTTPException(
                status_code=429,
                detail="Too many requests",
                headers={"Retry-After": check.headers.get("Retry-After", "1")},
            )
    return Depends(guard)

app = FastAPI()

@app.post("/api/orders", dependencies=[rate_limited("/api/orders")])
async def create_order():
    return {"ok": True}
`;

    case 'go':
      return `package limitzz

import (
	"bytes"
	"encoding/json"
	"net"
	"net/http"
	"os"
	"time"
)

const checkURL = "${base}/v1/check"

var client = &http.Client{Timeout: 500 * time.Millisecond}

// Limit wraps a handler: http.Handle("/api/orders", limitzz.Limit("/api/orders", orders))
func Limit(endpoint string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ip, _, _ := net.SplitHostPort(r.RemoteAddr)
		body, _ := json.Marshal(map[string]string{
			"endpoint": endpoint,
			"clientIp": ip,
			"userId":   r.Header.Get("X-User-Id"),
		})

		req, _ := http.NewRequestWithContext(r.Context(), http.MethodPost, checkURL, bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-API-Key", os.Getenv("LIMITZZ_API_KEY"))

		resp, err := client.Do(req)
		if err != nil {
			next.ServeHTTP(w, r) // Limitzz unreachable: fail open
			return
		}
		defer resp.Body.Close()

		if resp.StatusCode == http.StatusTooManyRequests {
			w.Header().Set("Retry-After", resp.Header.Get("Retry-After"))
			http.Error(w, "too many requests", http.StatusTooManyRequests)
			return
		}
		next.ServeHTTP(w, r)
	})
}
`;

    case 'java':
      return `// Spring Boot 3 / Java 17+
@Component
public class LimitzzFilter extends OncePerRequestFilter {

    private static final URI CHECK_URL = URI.create("${base}/v1/check");
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofMillis(300))
            .build();
    private final String apiKey = System.getenv("LIMITZZ_API_KEY");

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {

        // Endpoint must match a policy; here we use the request path directly
        String body = """
                {"endpoint": "%s", "clientIp": "%s"}
                """.formatted(req.getRequestURI(), req.getRemoteAddr());

        HttpRequest check = HttpRequest.newBuilder(CHECK_URL)
                .timeout(Duration.ofMillis(500))
                .header("Content-Type", "application/json")
                .header("X-API-Key", apiKey)
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build();

        try {
            HttpResponse<Void> r = http.send(check, HttpResponse.BodyHandlers.discarding());
            if (r.statusCode() == 429) {
                res.setStatus(429);
                res.setHeader("Retry-After", r.headers().firstValue("Retry-After").orElse("1"));
                return;
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (IOException e) {
            // Limitzz unreachable: fail open
        }
        chain.doFilter(req, res);
    }
}
`;

    case 'csharp':
      return `// ASP.NET Core 8, Program.cs
builder.Services.AddHttpClient("limitzz", c =>
{
    c.BaseAddress = new Uri("${base}");
    c.Timeout = TimeSpan.FromMilliseconds(500);
    c.DefaultRequestHeaders.Add("X-API-Key", builder.Configuration["LIMITZZ_API_KEY"]);
});

var app = builder.Build();

app.Use(async (ctx, next) =>
{
    var http = ctx.RequestServices.GetRequiredService<IHttpClientFactory>().CreateClient("limitzz");
    try
    {
        var check = await http.PostAsJsonAsync("/v1/check", new
        {
            endpoint = ctx.Request.Path.Value,   // must match a policy
            clientIp = ctx.Connection.RemoteIpAddress?.ToString(),
            userId = ctx.User.Identity?.Name,
        });

        if (check.StatusCode == HttpStatusCode.TooManyRequests)
        {
            ctx.Response.StatusCode = 429;
            ctx.Response.Headers["Retry-After"] =
                check.Headers.RetryAfter?.Delta?.TotalSeconds.ToString() ?? "1";
            return;
        }
    }
    catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
    {
        // Limitzz unreachable or timed out: fail open
    }
    await next();
});
`;

    case 'php':
      return `<?php
// Returns false when the caller should be limited.
function limitzz_allows(string $endpoint, ?string $userId = null): bool
{
    $ch = curl_init('${base}/v1/check');
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT_MS     => 500,
        CURLOPT_HTTPHEADER     => [
            'Content-Type: application/json',
            'X-API-Key: ' . getenv('LIMITZZ_API_KEY'),
        ],
        CURLOPT_POSTFIELDS     => json_encode([
            'endpoint' => $endpoint,
            'clientIp' => $_SERVER['REMOTE_ADDR'] ?? null,
            'userId'   => $userId,
        ]),
    ]);
    curl_exec($ch);
    $status = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);

    return $status !== 429; // 0 means unreachable: fail open
}

if (!limitzz_allows('/api/orders', $currentUserId)) {
    http_response_code(429);
    header('Retry-After: 1');
    exit('Too many requests');
}
`;

    case 'curl':
      return `curl -i -X POST "${base}/v1/check" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: $LIMITZZ_API_KEY" \\
  -d '{
    "endpoint": "/api/orders",
    "userId": "usr_42",
    "clientIp": "203.0.113.7"
  }'
`;
  }
}
