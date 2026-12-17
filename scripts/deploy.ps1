$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

Write-Host "==> 1/4 Running ruff + pytest safety gate..."
& "$RepoRoot\.venv\Scripts\ruff.exe" check src tests infra
& "$RepoRoot\.venv\Scripts\pytest.exe" -q

Write-Host "==> 2/4 Building Kohra Night-Board frontend..."
Push-Location "$RepoRoot\web"
npm run build
Pop-Location

Write-Host "==> 3/4 Deploying KohraWinterFogStack to ap-south-1 (Mumbai)..."
$env:CDK_DEFAULT_REGION = "ap-south-1"
$env:AWS_REGION = "ap-south-1"
npx aws-cdk@2 deploy KohraWinterFogStack --require-approval never --outputs-file "$RepoRoot\cdk-outputs.json"

$Outputs = Get-Content "$RepoRoot\cdk-outputs.json" | ConvertFrom-Json
$Bucket = $Outputs.KohraWinterFogStack.ConsoleBucketName
$Url = $Outputs.KohraWinterFogStack.CloudFrontConsoleUrl
$ApiUrl = $Outputs.KohraWinterFogStack.ApiFunctionUrl

Write-Host "==> 4/4 Uploading web/dist to private S3 bucket ($Bucket)..."
& "$env:LOCALAPPDATA\Programs\Amazon\AWSCLIV2\aws.exe" s3 sync "$RepoRoot\web\dist" "s3://$Bucket" --delete --region ap-south-1

Write-Host ""
Write-Host "KOHRA LIVE CONSOLE : $Url"
Write-Host "API FUNCTION URL   : $ApiUrl"
