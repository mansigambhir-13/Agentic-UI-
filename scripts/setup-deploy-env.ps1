# Copy deploy.env.example to deploy.env (if deploy.env does not exist)
# Then open deploy.env so you can add your real API keys.
# Usage: .\scripts\setup-deploy-env.ps1

$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$example = Join-Path $root "deploy.env.example"
$target = Join-Path $root "deploy.env"

if (Test-Path $target) {
    Write-Host "deploy.env already exists. Edit it to update keys."
    notepad $target
} else {
    Copy-Item $example $target
    Write-Host "Created deploy.env from deploy.env.example. Edit it and add your real keys."
    notepad $target
}
