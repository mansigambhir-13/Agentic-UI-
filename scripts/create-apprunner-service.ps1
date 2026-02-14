# Create App Runner service with env vars from deploy.env
# Prerequisites: ECR push done, IAM role AppRunnerECRAccessRole-deepagents exists, user has apprunner:CreateService
$ErrorActionPreference = "Stop"
# Project root: prefer folder containing deploy.env (run from project root)
$ProjectRoot = (Get-Location).Path
$DeployEnv = Join-Path $ProjectRoot "deploy.env"
if (-not (Test-Path $DeployEnv)) {
    $ProjectRoot = Split-Path -Parent $PSScriptRoot
    $DeployEnv = Join-Path $ProjectRoot "deploy.env"
}
if (-not (Test-Path $DeployEnv)) {
    Write-Error "deploy.env not found. Run from project root or ensure deploy.env exists."
    exit 1
}

# Load deploy.env into hashtable (skip comments/empty)
$envVars = @{}
Get-Content $DeployEnv | ForEach-Object {
    $line = $_.Trim()
    if ($line -and $line -notmatch '^\#') {
        $i = $line.IndexOf('=')
        if ($i -gt 0) {
            $k = $line.Substring(0, $i).Trim()
            $v = $line.Substring($i + 1).Trim()
            $envVars[$k] = $v
        }
    }
}

# Build RuntimeEnvironmentVariables as object for JSON (AWS expects key-value object)
$runtimeEnv = @{}
foreach ($k in $envVars.Keys) {
    $runtimeEnv[$k] = $envVars[$k]
}

$createServiceJson = @{
    ServiceName = "deepagents-lovable"
    SourceConfiguration = @{
        AuthenticationConfiguration = @{
            AccessRoleArn = "arn:aws:iam::842387632939:role/AppRunnerECRAccessRole-deepagents"
        }
        AutoDeploymentsEnabled = $false
        ImageRepository = @{
            ImageIdentifier = "842387632939.dkr.ecr.us-east-1.amazonaws.com/deepagents-lovable:latest"
            ImageRepositoryType = "ECR"
            ImageConfiguration = @{
                Port = "8000"
                RuntimeEnvironmentVariables = $runtimeEnv
            }
        }
    }
    InstanceConfiguration = @{
        Cpu = "1024"
        Memory = "3072"
    }
    HealthCheckConfiguration = @{
        Protocol = "HTTP"
        Path = "/ok"
        Interval = 20
        Timeout = 10
        HealthyThreshold = 1
        UnhealthyThreshold = 5
    }
} | ConvertTo-Json -Depth 10 -Compress

$jsonFile = Join-Path $ProjectRoot "scripts\apprunner-create-input.json"
# Write UTF-8 without BOM so AWS CLI accepts the JSON
$utf8NoBom = New-Object System.Text.UTF8Encoding $false
[System.IO.File]::WriteAllText($jsonFile, $createServiceJson, $utf8NoBom)

# Use relative path from current directory to avoid file:// space issues
$jsonRelative = "scripts\apprunner-create-input.json"
Write-Host "Created $jsonRelative - calling create-service..."
aws apprunner create-service --cli-input-json "file://$jsonRelative" --region us-east-1
