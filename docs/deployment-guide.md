# CloudPulse AWS Deployment Guide

> **Note:** This guide documents how to deploy CloudPulse on AWS. No live AWS deployment has been provisioned from this repository, and local development runs completely without AWS credentials.

## Recommended AWS Reference Architecture

1. **Compute (`Amazon ECS on Fargate` or `Amazon EC2`)**
   - **Option A (Recommended for production): Amazon ECS (Fargate)** with an **Application Load Balancer (ALB)** terminating HTTPS via **AWS Certificate Manager (ACM)**.
   - **Option B (Single-node portfolio / cost-optimized): Amazon EC2 (`t3.medium` or `t3.small`)** running Docker Compose behind an Nginx or ALB TLS terminator (supports `cAdvisor` container metrics directly via the host Docker socket).
2. **Database (`Amazon RDS for MySQL 8.0`)**
   - Deploy in **private subnets** with automated backups and Multi-AZ enabled for production.
   - Store the `DATABASE_URL` and `JWT_SECRET` in **AWS Secrets Manager** or **SSM Parameter Store (SecureString)**.
3. **Observability (`Prometheus + Grafana + Amazon CloudWatch`)**
   - Forward container stdout/stderr JSON logs (`pino`) to **Amazon CloudWatch Logs** using the `awslogs` log driver.
   - Run Prometheus and Grafana inside your private VPC subnet (or use **Amazon Managed Service for Prometheus** and **Amazon Managed Grafana**) and expose Grafana only via VPN or authenticated ALB rules.

## Security Groups & Networking

| Tier | Inbound Rules | Outbound Rules |
| --- | --- | --- |
| **ALB Security Group** | `443/TCP` (HTTPS) from `0.0.0.0/0`; `80/TCP` (redirect to 443) | To Frontend/Backend ECS tasks or EC2 |
| **App Security Group** | `80/TCP` & `4000/TCP` from ALB Security Group only | `3306/TCP` to RDS SG; `443/TCP` & `80/TCP` for monitored external service checks |
| **RDS MySQL Security Group** | `3306/TCP` from App Security Group only | None required |

> **Important SSRF Note:** Because `ALLOW_PRIVATE_MONITORING_TARGETS=false` by default, CloudPulse blocks health checks targeting `169.254.169.254` (AWS EC2 IMDSv1/v2) and VPC private CIDR ranges (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`). Keep IMDSv2 required (`HttpTokens: required`) on EC2 instances as defense-in-depth.

## Step-by-Step Deployment (EC2 + RDS + ACM HTTPS)

### 1. Provision Amazon RDS for MySQL 8.0
1. Create an RDS MySQL 8.0 instance in private subnets.
2. Create the `cloudpulse` database and a dedicated least-privilege database user.
3. Attach the RDS Security Group allowing `3306/TCP` only from your EC2/ECS Security Group.

### 2. Provision IAM Role & Secrets
1. Create an IAM role for your EC2 instance / ECS task execution with:
   - `AmazonEC2ContainerRegistryReadOnly` (if pulling images from ECR)
   - `CloudWatchLogsFullAccess` (scoped to `/cloudpulse/*` log groups)
   - `secretsmanager:GetSecretValue` (scoped to `cloudpulse/*` secrets)
2. Store production values in Secrets Manager:
   - `DATABASE_URL`
   - `JWT_SECRET` (cryptographically random 64-char hex string)
   - `GRAFANA_ADMIN_PASSWORD`

### 3. Build & Push Container Images (Optional ECR Path)
```bash
aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin <ACCOUNT_ID>.dkr.ecr.us-east-1.amazonaws.com

docker build -t cloudpulse-backend ./backend
docker tag cloudpulse-backend:latest <ACCOUNT_ID>.dkr.ecr.us-east-1.amazonaws.com/cloudpulse-backend:latest
docker push <ACCOUNT_ID>.dkr.ecr.us-east-1.amazonaws.com/cloudpulse-backend:latest

docker build -t cloudpulse-frontend --build-arg VITE_API_URL=/api ./frontend
docker tag cloudpulse-frontend:latest <ACCOUNT_ID>.dkr.ecr.us-east-1.amazonaws.com/cloudpulse-frontend:latest
docker push <ACCOUNT_ID>.dkr.ecr.us-east-1.amazonaws.com/cloudpulse-frontend:latest
```

### 4. Run Database Migrations & Start Services
On the target EC2 host (or as an ECS one-off migration task before rolling out new tasks):
```bash
# Run Prisma migrations against RDS
docker run --rm --env-file .env.prod <BACKEND_IMAGE> npx prisma migrate deploy

# Start the stack on EC2
docker compose --env-file .env.prod up -d
```
*Note: When using Amazon RDS, remove or skip the local `mysql` container in `docker-compose.yml` and point `DATABASE_URL` to your RDS endpoint.*

### 5. Configure HTTPS & Domain
1. Point your domain (`monitoring.yourdomain.com`) to the ALB DNS name using **Amazon Route 53** (`A` Alias record).
2. Request a public TLS certificate in **AWS Certificate Manager (ACM)**.
3. Configure the ALB HTTPS (`443`) listener with TLS 1.3/1.2 policy forwarding to the frontend target group, and set `FRONTEND_URL=https://monitoring.yourdomain.com` in backend environment variables.
4. Enable WebSocket stickiness/idle timeout (>= 60s) on the ALB target group for Socket.IO connections.
