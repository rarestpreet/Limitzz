package com.project.limiter.config;

import io.swagger.v3.oas.models.Components;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.info.License;
import io.swagger.v3.oas.models.security.SecurityRequirement;
import io.swagger.v3.oas.models.security.SecurityScheme;
import io.swagger.v3.oas.models.servers.Server;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.util.List;

/**
 * OpenAPI description served at /v3/api-docs (and Swagger UI at /swagger-ui.html, local only behind Nginx).
 * The committed docs/openapi.yaml is generated from this; CI fails when they differ.
 *
 * Two ways to authenticate: X-API-Key (decisions, feedback, and projects / policies for MANAGE-scoped keys)
 * and a Bearer session token from /auth/login (everything in the console).
 */
@Configuration
public class OpenApiConfig {

    public static final String API_KEY = "apiKey";
    public static final String SESSION = "session";

    /**
     * Reason codes are an open set: listed as x-extensible-enum (not a strict enum) on reason / reasons, so generated
     * clients keep accepting codes added later.
     */
    @Bean
    public org.springdoc.core.customizers.OpenApiCustomizer reasonCodesCustomizer() {
        java.util.List<String> codes = java.util.Arrays.stream(com.project.limiter.model.enums.ReasonCode.values())
                .map(Enum::name).toList();
        return openApi -> {
            if (openApi.getComponents() == null || openApi.getComponents().getSchemas() == null) {
                return;
            }
            io.swagger.v3.oas.models.media.Schema<?> response = openApi.getComponents().getSchemas().get("RateLimitCheckResponse");
            if (response == null || response.getProperties() == null) {
                return;
            }
            String note = "Machine-readable reason code. Known values are listed in x-extensible-enum; more are added over time.";
            io.swagger.v3.oas.models.media.Schema<?> reason = response.getProperties().get("reason");
            if (reason != null) {
                reason.setDescription("First reason of a refusal (null when allowed). " + note);
                reason.addExtension("x-extensible-enum", codes);
            }
            io.swagger.v3.oas.models.media.Schema<?> reasons = response.getProperties().get("reasons");
            if (reasons != null && reasons.getItems() != null) {
                reasons.setDescription("All reasons, in order; empty for a plain allow.");
                reasons.getItems().setDescription(note);
                reasons.getItems().addExtension("x-extensible-enum", codes);
            }
        };
    }

    /**
     * The polymorphic policy settings are Jackson-typed (algorithm config by its fields, key strategy by "type");
     * springdoc renders them as an empty parent merged with each variant and uses Java class names as type values.
     * Rewrite them to what the API really accepts, so generated SDK models can be constructed.
     */
    @Bean
    public org.springdoc.core.customizers.OpenApiCustomizer polymorphicSettingsCustomizer() {
        return openApi -> {
            if (openApi.getComponents() == null || openApi.getComponents().getSchemas() == null) {
                return;
            }
            var schemas = openApi.getComponents().getSchemas();
            schemas.put("TokenBucketConfig", object("Rate + burst: up to capacity at once, refilled by refillRate every refillIntervalMs; idle buckets kept ttlMs.",
                    java.util.Map.of("capacity", integer(), "refillRate", integer(), "refillIntervalMs", integer(), "ttlMs", integer()),
                    java.util.List.of("capacity", "refillRate", "refillIntervalMs", "ttlMs")));
            schemas.put("AnchoredWindowConfig", object("Fixed window: limit requests per windowMs.",
                    java.util.Map.of("limit", integer(), "windowMs", integer()), java.util.List.of("limit", "windowMs")));
            schemas.put("AlgorithmConfig", new io.swagger.v3.oas.models.media.Schema<>()
                    .description("TokenBucketConfig for TOKEN_BUCKET, AnchoredWindowConfig for ANCHORED_WINDOW (recognised by its fields).")
                    .oneOf(java.util.List.of(ref("TokenBucketConfig"), ref("AnchoredWindowConfig"))));

            schemas.put("IpKeyStrategy", typed("Count per end-user IP (clientIp).", java.util.List.of("IP"), null));
            schemas.put("UserKeyStrategy", typed("Count per user (userId).", java.util.List.of("USER", "USER_ID"), null));
            schemas.put("EndpointKeyStrategy", typed("One shared count for the endpoint.", java.util.List.of("ENDPOINT", "API_NAME"), null));
            java.util.Map<String, io.swagger.v3.oas.models.media.Schema> composite = new java.util.LinkedHashMap<>();
            composite.put("fields", new io.swagger.v3.oas.models.media.ArraySchema()
                    .items(new io.swagger.v3.oas.models.media.StringSchema()._enum(java.util.List.of("USER_ID", "IP", "ENDPOINT")))
                    .description("Fields combined into one key, e.g. [\"USER_ID\", \"IP\"]."));
            composite.put("strategies", new io.swagger.v3.oas.models.media.ArraySchema().items(ref("KeyStrategyConfig")));
            schemas.put("CompositeKeyStrategy", typed("Count per combination of fields.", java.util.List.of("COMPOSITE", "CUSTOM"), composite));
            schemas.put("KeyStrategyConfig", new io.swagger.v3.oas.models.media.Schema<>()
                    .description("What the policy counts per, selected by type.")
                    .oneOf(java.util.List.of(ref("IpKeyStrategy"), ref("UserKeyStrategy"), ref("EndpointKeyStrategy"), ref("CompositeKeyStrategy")))
                    .discriminator(new io.swagger.v3.oas.models.media.Discriminator().propertyName("type")
                            .mapping("IP", "#/components/schemas/IpKeyStrategy")
                            .mapping("USER", "#/components/schemas/UserKeyStrategy")
                            .mapping("USER_ID", "#/components/schemas/UserKeyStrategy")
                            .mapping("ENDPOINT", "#/components/schemas/EndpointKeyStrategy")
                            .mapping("API_NAME", "#/components/schemas/EndpointKeyStrategy")
                            .mapping("COMPOSITE", "#/components/schemas/CompositeKeyStrategy")
                            .mapping("CUSTOM", "#/components/schemas/CompositeKeyStrategy")));
        };
    }

    private static io.swagger.v3.oas.models.media.Schema<?> ref(String name) {
        return new io.swagger.v3.oas.models.media.Schema<>().$ref("#/components/schemas/" + name);
    }

    private static io.swagger.v3.oas.models.media.Schema<?> integer() {
        return new io.swagger.v3.oas.models.media.IntegerSchema().format("int64").minimum(java.math.BigDecimal.ONE);
    }

    @SuppressWarnings({"rawtypes", "unchecked"})
    private static io.swagger.v3.oas.models.media.Schema<?> object(String description, java.util.Map<String, io.swagger.v3.oas.models.media.Schema<?>> properties,
                                                                  java.util.List<String> required) {
        io.swagger.v3.oas.models.media.Schema schema = new io.swagger.v3.oas.models.media.ObjectSchema().description(description)
                .required(required);
        new java.util.TreeMap<>(properties).forEach(schema::addProperty);
        return schema;
    }

    @SuppressWarnings({"rawtypes", "unchecked"})
    private static io.swagger.v3.oas.models.media.Schema<?> typed(String description, java.util.List<String> types,
                                                                 java.util.Map<String, io.swagger.v3.oas.models.media.Schema> extra) {
        io.swagger.v3.oas.models.media.Schema schema = new io.swagger.v3.oas.models.media.ObjectSchema().description(description)
                .required(java.util.List.of("type"));
        schema.addProperty("type", new io.swagger.v3.oas.models.media.StringSchema()._enum(types));
        if (extra != null) {
            extra.forEach(schema::addProperty);
        }
        return schema;
    }

    @Bean
    public OpenAPI limitzzOpenApi() {
        return new OpenAPI()
                .info(new Info()
                        .title("Limitzz API")
                        .version("2.5.0")
                        .description("Rate limiting and API protection as a service. Decisions: POST /v1/check with "
                                + "X-API-Key. Every decision carries a decisionId and reason codes; new reason codes are "
                                + "added over time, so treat unknown codes generically.")
                        .license(new License().name("Proprietary")))
                // A fixed, relative server keeps the generated spec identical on every machine
                .servers(List.of(new Server().url("/").description("The Limitzz API you are connected to")))
                .components(new Components()
                        .addSecuritySchemes(API_KEY, new SecurityScheme()
                                .type(SecurityScheme.Type.APIKEY)
                                .in(SecurityScheme.In.HEADER)
                                .name("X-API-Key")
                                .description("API key from Key Studio. CHECK scope: /v1/check, /v1/feedback. MANAGE scope "
                                        + "also: create, read and update projects and policies, and createIfNotExist."))
                        .addSecuritySchemes(SESSION, new SecurityScheme()
                                .type(SecurityScheme.Type.HTTP)
                                .scheme("bearer")
                                .description("Session token from POST /auth/login (console).")))
                .addSecurityItem(new SecurityRequirement().addList(SESSION))
                .addSecurityItem(new SecurityRequirement().addList(API_KEY));
    }
}
