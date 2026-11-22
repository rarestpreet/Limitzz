package com.project.limiter.config;

import com.project.limiter.security.ApiKeyManagementFilter;
import com.project.limiter.security.AuthRateLimitingFilter;
import com.project.limiter.security.CustomAccessDeniedHandler;
import com.project.limiter.security.CustomAuthenticationEntryPoint;
import com.project.limiter.security.SessionAuthenticationFilter;
import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.authentication.configuration.AuthenticationConfiguration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;

@Configuration
@EnableWebSecurity
@RequiredArgsConstructor
public class SecurityConfig {

        private final AuthRateLimitingFilter authRateLimitingFilter;
        private final SessionAuthenticationFilter sessionAuthenticationFilter;
        private final ApiKeyManagementFilter apiKeyManagementFilter;
        private final CustomAuthenticationEntryPoint customAuthenticationEntryPoint;
        private final CustomAccessDeniedHandler customAccessDeniedHandler;

        @Bean
        public PasswordEncoder passwordEncoder() {
                return new BCryptPasswordEncoder();
        }

        @Bean
        public AuthenticationManager authenticationManager(AuthenticationConfiguration authenticationConfiguration)
                        throws Exception {
                return authenticationConfiguration.getAuthenticationManager();
        }

        @Bean
        public SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
                http
                                .csrf(AbstractHttpConfigurer::disable)
                                .cors(Customizer.withDefaults())
                                .sessionManagement(session -> session
                                                .sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                                .exceptionHandling(exceptions -> exceptions
                                                .authenticationEntryPoint(customAuthenticationEntryPoint)
                                                .accessDeniedHandler(customAccessDeniedHandler))
                                .authorizeHttpRequests(auth -> auth
                                                .requestMatchers(HttpMethod.POST,
                                                                "/v1/check",
                                                                "/v1/feedback",
                                                                "/v1/trial/check",
                                                                "/auth/register",
                                                                "/auth/login",
                                                                "/auth/password-otp-generate",
                                                                "/auth/password-reset",
                                                                "/customers/register",
                                                                "/customers/login",
                                                                "/customers/password-otp-generate",
                                                                "/customers/password-reset")
                                                .permitAll()
                                                .requestMatchers(HttpMethod.GET, "/limits").permitAll()
                                                .requestMatchers(
                                                                "/test/rate-limit/**",
                                                                "/health/**",
                                                                "/actuator/**",
                                                                "/v3/api-docs",
                                                                "/v3/api-docs/**",
                                                                "/v3/api-docs.yaml",
                                                                "/swagger-ui/**",
                                                                "/swagger-ui.html")
                                                .permitAll()
                                                .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                                                .anyRequest().authenticated())
                                .addFilterBefore(authRateLimitingFilter,
                                                UsernamePasswordAuthenticationFilter.class)
                                .addFilterBefore(sessionAuthenticationFilter,
                                                UsernamePasswordAuthenticationFilter.class)
                                .addFilterBefore(apiKeyManagementFilter,
                                                UsernamePasswordAuthenticationFilter.class);

                return http.build();
        }
}
