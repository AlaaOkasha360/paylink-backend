# Deployment comparison: local compose vs two cloud options

The same six containers in each case: app, PostgreSQL, RabbitMQ and three mock billers (in production the mocks would be replaced by the real billers' APIs).

| | **1. Local: docker compose on a team laptop** (current) | **2. One cloud VM running the same compose file** (e.g. AWS EC2) | **3. Managed containers + managed services** (e.g. AWS ECS Fargate + RDS PostgreSQL + Amazon MQ for RabbitMQ) |
|---|---|---|---|
| **How we deploy** | Push to `main` → self-hosted runner → `scripts/deploy.sh` (health check + automatic rollback) | Same script over SSH or a runner on the VM | Push image to a registry, update the ECS service (rolling or blue/green deploy) |
| **Monthly cost (estimate)** | $0 extra (laptop and electricity already paid) | ≈ $30–45: one t3.medium (2 vCPU, 4 GB) on-demand ≈ $30 + disk, IP and backups | ≈ $90–130: Fargate 1 vCPU/2 GB task ≈ $36 + RDS db.t4g.micro ≈ $12 + storage + Amazon MQ mq.t3.micro ≈ $25 + load balancer ≈ $20 |
| **Scaling** | None beyond the laptop's CPU/RAM | Vertical only (bigger VM, with a restart) | Horizontal: more app tasks behind the load balancer. The database and broker scale by choosing bigger managed sizes. |
| **Availability** | Down when the laptop sleeps or is offline; no backups | Single VM in one zone; survives laptop issues but not a VM or zone failure | Tasks restart automatically; RDS and Amazon MQ can run Multi-AZ (roughly double their cost) |
| **Main risks** | Single point of failure; demo credentials (`change_me`); not reachable by billers or customers | We patch the OS, Docker, PostgreSQL and RabbitMQ ourselves; backups and TLS are our job | Higher cost, more AWS configuration (IAM, VPC, security groups), vendor lock-in |
| **Operations effort** | Lowest | Medium (everything on one box is ours) | Lowest day-to-day; highest initial setup |
| **Fit for PayLink** | ✅ Course demo and development | Small pilot with few users | Real money and real customers |

**Recommendation.** Keep the **local compose** deployment for the course: it costs nothing, the pipeline already deploys and rolls back automatically, and the brief asks for a local deployment. For a real launch, choose **option 3**. A payment system needs managed backups, Multi-AZ for PostgreSQL, and the ability to add app tasks when traffic rises; patching a single VM ourselves (option 2) is the riskiest place to keep customers' money. The modular monolith ([ADR 0001](../adr/0001-architecture-style.md)) moves to option 3 unchanged: the same image, with `DB_HOST` and `BROKER_URL` pointing at the managed services.

**Price assumptions.** Estimates, checked 16 Dec 2026, US East (N. Virginia) on-demand list prices, about 730 hours per month, before taxes and free tier:
- Fargate ≈ $0.0405 per vCPU-hour + $0.0045 per GB-hour ([AWS Fargate pricing](https://aws.amazon.com/fargate/pricing/))
- RDS db.t4g.micro PostgreSQL ≈ $12/month ([Bytebase RDS price list](https://www.bytebase.com/dbcost/rds/instance/db.t4g.micro/))
- Amazon MQ mq.t3.micro ≈ $0.034/hour, from a third-party source ([DEV Community](https://dev.to/cloudwiseteam/amazon-mq-pricing-whats-really-on-your-bill-48j0); official page: [Amazon MQ pricing](https://aws.amazon.com/amazon-mq/pricing/))
- EC2 t3.medium ≈ $0.042/hour ([EC2 on-demand pricing](https://aws.amazon.com/ec2/pricing/on-demand/))

Prices in other regions (for example Frankfurt or Bahrain, closer to Egypt) are typically 10–20% higher. Check the official pages before using these numbers in a budget.
