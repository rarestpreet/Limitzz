package com.project.limiter.service;

import com.project.limiter.exception.DuplicateResourceException;
import com.project.limiter.exception.ResourceNotFoundException;
import com.project.limiter.model.Customer;
import com.project.limiter.model.Project;
import com.project.limiter.model.enums.ProjectStatus;
import com.project.limiter.repository.CustomerRepository;
import com.project.limiter.repository.ProjectRepository;
import com.project.limiter.security.Actor;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.UUID;

/**
 * Race-safe "find or create" of a project by name (PUT /projects/by-name/{name}, and the project of an
 * auto-created policy). Project names are unique per account in the database, so when two callers create the
 * same name at once one insert fails and re-reads the winner.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class ProjectProvisioner {

    public static final String DEFAULT_PROJECT_NAME = "Default";

    public record Provisioned(Project project, boolean created) {
    }

    private final ProjectRepository projectRepository;
    private final CustomerRepository customerRepository;
    private final ResourceLimitGuard resourceLimitGuard;
    private final PlatformTransactionManager transactionManager;

    public Provisioned ensure(UUID customerId, String rawName, Actor actor) {
        String name = rawName == null ? "" : rawName.trim();
        if (name.isEmpty() || name.length() > 150) {
            throw new IllegalArgumentException("Project name must be 1 to 150 characters");
        }
        Project existing = projectRepository.findByCustomerIdAndName(customerId, name).orElse(null);
        if (existing != null) {
            return new Provisioned(usable(existing), false);
        }
        resourceLimitGuard.requireProjectCapacity(customerId);
        TransactionTemplate tx = new TransactionTemplate(transactionManager);
        tx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        try {
            Project created = tx.execute(status -> {
                Customer customer = customerRepository.findById(customerId)
                        .orElseThrow(() -> new ResourceNotFoundException("Customer not found with ID: " + customerId));
                return projectRepository.saveAndFlush(Project.builder()
                        .customer(customer)
                        .name(name)
                        .status(ProjectStatus.ACTIVE)
                        .createdBy(actor.name())
                        .createdVia(actor.via())
                        .build());
            });
            log.info("Project '{}' created for customerId {} ({})", name, customerId, actor.via());
            return new Provisioned(created, true);
        } catch (DataIntegrityViolationException race) {
            Project winner = projectRepository.findByCustomerIdAndName(customerId, name)
                    .orElseThrow(() -> race);
            return new Provisioned(usable(winner), false);
        }
    }

    private static Project usable(Project project) {
        if (project.getStatus() == ProjectStatus.TERMINATED) {
            throw new DuplicateResourceException("A deleted project already uses the name '" + project.getName()
                    + "'. Choose another name.");
        }
        return project;
    }
}
