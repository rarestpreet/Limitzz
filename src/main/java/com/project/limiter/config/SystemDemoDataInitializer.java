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

    public static final UUID DEMO_CUSTOMER_ID = UUID.fromString("00000000-0000-0000-0000-000000000001");
    public static final UUID DEMO_PROJECT_ID = UUID.fromString("00000000-0000-0000-0000-000000000002");
    public static final UUID DEMO_TOKEN_BUCKET_POLICY_ID = UUID.fromString("00000000-0000-0000-0000-000000000003");
    public static final UUID DEMO_ANCHORED_WINDOW_POLICY_ID = UUID.fromString("00000000-0000-0000-0000-000000000004");

    private final CustomerRepository customerRepository;
    private final ProjectRepository projectRepository;
    private final PolicyRepository policyRepository;

    @Override
    @Transactional
    public void run(String... args) {
        initializeDemoData();
    }

    public void initializeDemoData() {
        if (customerRepository.existsById(DEMO_CUSTOMER_ID)) {
            log.info("System demo policies and accounts already initialized.");
            return;
        }

        log.info("Seeding system demo customer, project, and pre-configured policies...");

        Customer demoCustomer = Customer.builder()
                .id(DEMO_CUSTOMER_ID)
                .name("System Demo")
                .email("demo@system.rlaas.internal")
                .password("$2a$10$DEMO_SYSTEM_NON_LOGIN_ACCOUNT_DUMMY_HASH_ONLY")
                .status(CustomerAccountStatus.ACTIVE)
                .registrationFingerprint("system-demo-reserved-fingerprint")
                .build();
        customerRepository.save(demoCustomer);

        Project demoProject = Project.builder()
                .id(DEMO_PROJECT_ID)
                .customer(demoCustomer)
                .name("Demo Project")
                .status(ProjectStatus.ACTIVE)
                .build();
        projectRepository.save(demoProject);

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
                .id(DEMO_TOKEN_BUCKET_POLICY_ID)
                .project(demoProject)
                .name("Demo Token Bucket")
                .endpoint("/demo/token-bucket")
                .algorithmType(AlgorithmType.TOKEN_BUCKET)
                .algorithmConfig(tokenBucketConfig)
                .keyStrategy(tokenBucketKeyStrategy)
                .failMode(FailMode.FAIL_CLOSED)
                .status(PolicyStatus.ACTIVE)
                .build();
        policyRepository.save(tokenBucketPolicy);

        // 2. Seed Demo Anchored Window Policy
        AnchoredWindowConfig anchoredWindowConfig = AnchoredWindowConfig.builder()
                .limit(50L)
                .windowMs(60000L)
                .build();

        CompositeKeyStrategy anchoredWindowKeyStrategy = CompositeKeyStrategy.builder()
                .fields(List.of("IP"))
                .build();

        Policy anchoredWindowPolicy = Policy.builder()
                .id(DEMO_ANCHORED_WINDOW_POLICY_ID)
                .project(demoProject)
                .name("Demo Anchored Window")
                .endpoint("/demo/anchored-window")
                .algorithmType(AlgorithmType.ANCHORED_WINDOW)
                .algorithmConfig(anchoredWindowConfig)
                .keyStrategy(anchoredWindowKeyStrategy)
                .failMode(FailMode.FAIL_CLOSED)
                .status(PolicyStatus.ACTIVE)
                .build();
        policyRepository.save(anchoredWindowPolicy);

        log.info("Successfully seeded demo policies: Token Bucket (/demo/token-bucket) and Anchored Window (/demo/anchored-window).");
    }
}
