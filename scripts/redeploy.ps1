# Full redeploy: LangGraph base -> Docker deploy image -> ECR push
# Optionally trigger App Runner deployment.
# Prerequisites: Docker running, AWS CLI configured, agent/.venv with langgraph-cli
# Usage: .\scripts\redeploy.ps1
#        .\scripts\redeploy.ps1 -TriggerAppRunner   # also start App Runner deployment
# Optional: $env:AWS_REGION = "ap-south-1"

param(
    [switch]$TriggerAppRunner,
    [string]$ServiceArn = $env:APPRUNNER_SERVICE_ARN
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)

Push-Location $ProjectRoot

try {
    Write-Host "=== 1. Building LangGraph base image ==="
    Push-Location agent
    & .\.venv\Scripts\Activate.ps1
    langgraph build -t deepagents-lovable-base:latest
    if ($LASTEXITCODE -ne 0) {
        Write-Host "langgraph build failed. Try: docker build -f Dockerfile.standalone -t deepagents-lovable:latest ."
        exit 1
    }
    Pop-Location

    Write-Host "=== 2. Building deploy image (with Node.js) ==="
    docker build -f Dockerfile.deploy -t deepagents-lovable:latest .
    if ($LASTEXITCODE -ne 0) { exit 1 }

    Write-Host "=== 3. Pushing to ECR ==="
    & "$PSScriptRoot\ecr-push.ps1"
    if ($LASTEXITCODE -ne 0) { exit 1 }

    if ($TriggerAppRunner -and $ServiceArn) {
        Write-Host "=== 4. Triggering App Runner deployment ==="
        $region = if ($env:AWS_REGION) { $env:AWS_REGION } else { "ap-south-1" }
        aws apprunner start-deployment --service-arn $ServiceArn --region $region
    } elseif ($TriggerAppRunner) {
        Write-Host "Set APPRUNNER_SERVICE_ARN or pass -ServiceArn to trigger App Runner."
    }
} finally {
    Pop-Location
}

Write-Host "Done. If frontend needs new backend URL, set VITE_API_URL in Amplify and redeploy."
