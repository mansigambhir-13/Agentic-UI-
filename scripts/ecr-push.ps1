# Push deepagents-lovable image to AWS ECR
# Prerequisites: Docker running, image built. Uses deploy.env AWS keys if present, else aws configure.
# Usage: .\scripts\ecr-push.ps1
# Optional: $env:AWS_REGION = "us-east-1" to override region

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$DeployEnv = Join-Path $ProjectRoot "deploy.env"
if (Test-Path $DeployEnv) {
    Get-Content $DeployEnv | ForEach-Object {
        $line = $_.Trim()
        if ($line -and $line -notmatch '^\#') {
            $i = $line.IndexOf('=')
            if ($i -gt 0) {
                $k = $line.Substring(0, $i).Trim()
                $v = $line.Substring($i + 1).Trim()
                if ($k -match '^[A-Za-z_][A-Za-z0-9_]*$') { [System.Environment]::SetEnvironmentVariable($k, $v, "Process") }
            }
        }
    }
    Write-Host "Loaded AWS env from deploy.env"
}
$AWS_REGION = if ($env:AWS_REGION) { $env:AWS_REGION } else { "us-east-1" }
$AWS_ACCOUNT_ID = (aws sts get-caller-identity --query Account --output text)
$ECR_URI = "$AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com"
$REPO = "deepagents-lovable"

Write-Host "Region: $AWS_REGION | Account: $AWS_ACCOUNT_ID | ECR: $ECR_URI/$REPO"

# Create repo if it doesn't exist (ignore error if exists)
aws ecr create-repository --repository-name $REPO --region $AWS_REGION 2>$null

# Login
aws ecr get-login-password --region $AWS_REGION | docker login --username AWS --password-stdin $ECR_URI

# Tag and push
docker tag "${REPO}:latest" "${ECR_URI}/${REPO}:latest"
docker push "${ECR_URI}/${REPO}:latest"

Write-Host "Pushed ${ECR_URI}/${REPO}:latest"
