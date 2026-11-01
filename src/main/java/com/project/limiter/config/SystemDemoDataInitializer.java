package com.project.limiter.config;

import com.project.limiter.model.Customer;
import com.project.limiter.model.Policy;
import com.project.limiter.model.Project;
import com.project.limiter.model.enums.AlgorithmType;
import com.project.limiter.model.enums.CustomerAccountStatus;
import com.project.limiter.model.enums.FailMode;
import com.project.limiter.model.enums.PolicyStatus;
import com.project.limiter.model.enums.ProjectStatus;
import com.project.limiter.model.strategy.CompositeKeyStrategy;
import com.project.limiter.cache.PolicyCacheService;
import com.project.limiter.repository.CustomerRepository;
import com.project.limiter.repository.PolicyRepository;
import com.project.limiter.repository.ProjectRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.CommandLineRunner;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

@Slf4j
@Component
@RequiredArgsConstructor
public class SystemDemoDataInitializer implements CommandLineRunner {

    public static final String DEMO_CUSTOMER_EMAIL = "demo@system.limitzz.internal";
    public static final String DEMO_PROJECT_NAME = "Demo Project";

    public static UUID DEMO_CUSTOMER_ID;
    public static UUID DEMO_PROJECT_ID;
    public static UUID DEMO_TOKEN_BUCKET_POLICY_ID;
    public static UUID DEMO_ANCHORED_WINDOW_POLICY_ID;

    private final CustomerRepository customerRepository;
    private final ProjectRepository projectRepository;
    private final PolicyRepository policyRepository;
    private final PolicyCacheService policyCacheService;

    @Override
    @Transactional
    public void run(String... args) {
        initializeDemoData();
    }

    public void initializeDemoData() {
        Customer demoCustomer = customerRepository.findByEmail(DEMO_CUSTOMER_EMAIL)
                .orElseGet(() -> customerRepository.save(
                        Customer.builder()
                                .name("System Demo")
                                .email(DEMO_CUSTOMER_EMAIL)
                                .password("$2a$10$DEMO_SYSTEM_NON_LOGIN_ACCOUNT_DUMMY_HASH_ONLY")
                                .status(CustomerAccountStatus.ACTIVE)
                                .registrationFingerprint("system-demo-reserved-fingerprint")
                                .build()
                ));
        DEMO_CUSTOMER_ID = demoCustomer.getId();

        Project demoProject = projectRepository.findByCustomerIdAndName(demoCustomer.getId(), DEMO_PROJECT_NAME)
                .orElseGet(() -> projectRepository.save(
                        Project.builder()
                                .customer(demoCustomer)
                                .name(DEMO_PROJECT_NAME)
                                .status(ProjectStatus.ACTIVE)
                                .build()
                ));
        DEMO_PROJECT_ID = demoProject.getId();

        List<Policy> existingPolicies = policyRepository.findByProjectId(demoProject.getId());
        if (existingPolicies.isEmpty()) {
            log.info("Seeding system demo customer, project, and pre-configured policies...");

            // 1. Seed Demo Token Bucket Policy
            TokenBucketConfig tokenBucketConfig = TokenBucketConfig.builder()
                    .capacity(20L)
                    .refillRate(5)
                    .refillIntervalMs(1000L)
                    .ttlMs(60000L)
                    .build();

            CompositeKeyStrategy tokenBucketKeyStrategy = CompositeKeyStrategy.builder()
                    .fields(List.of("USER", "IP"))
                    .build();

            Policy tokenBucketPolicy = Policy.builder()
                    .project(demoProject)
                    .name("Demo Token Bucket")
                    .endpoint("/demo/token-bucket")
                    .algorithmType(AlgorithmType.TOKEN_BUCKET)
                    .algorithmConfig(tokenBucketConfig)
                    .keyStrategy(tokenBucketKeyStrategy)
                    .failMode(FailMode.FAIL_CLOSED)
                    .status(PolicyStatus.ACTIVE)
                    .build();
            tokenBucketPolicy = policyRepository.save(tokenBucketPolicy);
            DEMO_TOKEN_BUCKET_POLICY_ID = tokenBucketPolicy.getId();
            policyCacheService.put(tokenBucketPolicy);

            // 2. Seed Demo Anchored Window Policy
            AnchoredWindowConfig anchoredWindowConfig = AnchoredWindowConfig.builder()
                    .limit(50L)
                    .windowMs(60000L)
                    .build();

            CompositeKeyStrategy anchoredWindowKeyStrategy = CompositeKeyStrategy.builder()
                    .fields(List.of("IP"))
                    .build();

            Policy anchoredWindowPolicy = Policy.builder()
                    .project(demoProject)
                    .name("Demo Anchored Window")
                    .endpoint("/demo/anchored-window")
                    .algorithmType(AlgorithmType.ANCHORED_WINDOW)
                    .algorithmConfig(anchoredWindowConfig)
                    .keyStrategy(anchoredWindowKeyStrategy)
                    .failMode(FailMode.FAIL_CLOSED)
                    .status(PolicyStatus.ACTIVE)
                    .build();
            anchoredWindowPolicy = policyRepository.save(anchoredWindowPolicy);
            DEMO_ANCHORED_WINDOW_POLICY_ID = anchoredWindowPolicy.getId();
            policyCacheService.put(anchoredWindowPolicy);

            log.info("Successfully seeded and cached demo policies: Token Bucket ({}) and Anchored Window ({}).",
                    DEMO_TOKEN_BUCKET_POLICY_ID, DEMO_ANCHORED_WINDOW_POLICY_ID);
        } else {
            for (Policy policy : existingPolicies) {
                policyCacheService.put(policy);
                if (policy.getAlgorithmType() == AlgorithmType.TOKEN_BUCKET && DEMO_TOKEN_BUCKET_POLICY_ID == null) {
                    DEMO_TOKEN_BUCKET_POLICY_ID = policy.getId();
                } else if (policy.getAlgorithmType() == AlgorithmType.ANCHORED_WINDOW && DEMO_ANCHORED_WINDOW_POLICY_ID == null) {
                    DEMO_ANCHORED_WINDOW_POLICY_ID = policy.getId();
                }
            }
            if (DEMO_TOKEN_BUCKET_POLICY_ID == null && !existingPolicies.isEmpty()) {
                DEMO_TOKEN_BUCKET_POLICY_ID = existingPolicies.get(0).getId();
            }
            log.info("System demo policies already exist for project '{}'. Pre-warmed cache with {} policies. Token Bucket: {}, Anchored Window: {}",
                    DEMO_PROJECT_NAME, existingPolicies.size(), DEMO_TOKEN_BUCKET_POLICY_ID, DEMO_ANCHORED_WINDOW_POLICY_ID);
        }
    }
}
