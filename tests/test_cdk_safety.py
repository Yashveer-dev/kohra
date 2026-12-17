"""CloudFormation / CDK template safety assertions for KohraStack (`ap-south-1`)."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import aws_cdk as cdk
from aws_cdk.assertions import Match, Template

from infra.stack import KohraStack


def test_cdk_template_enforces_pitr_ttl_arm64_private_s3_and_alarms() -> None:
    app = cdk.App()
    stack = KohraStack(
        app,
        "TestKohraStack",
        env=cdk.Environment(account="136808414881", region="ap-south-1"),
    )
    template = Template.from_stack(stack)

    # 1. DynamoDB has Point-in-Time Recovery + TTL enabled
    template.has_resource_properties(
        "AWS::DynamoDB::Table",
        {
            "BillingMode": "PAY_PER_REQUEST",
            "PointInTimeRecoverySpecification": {"PointInTimeRecoveryEnabled": True},
            "TimeToLiveSpecification": {"AttributeName": "ttl", "Enabled": True},
        },
    )

    # 2. Lambda runs Python 3.13 on Graviton2 (arm64) with X-Ray Active tracing
    template.has_resource_properties(
        "AWS::Lambda::Function",
        {
            "Runtime": "python3.13",
            "Architectures": ["arm64"],
            "TracingConfig": {"Mode": "Active"},
        },
    )

    # 3. S3 bucket blocks ALL public access
    template.has_resource_properties(
        "AWS::S3::Bucket",
        {
            "PublicAccessBlockConfiguration": {
                "BlockPublicAcls": True,
                "BlockPublicPolicy": True,
                "IgnorePublicAcls": True,
                "RestrictPublicBuckets": True,
            }
        },
    )

    # 4. Step Functions state machine + CloudFront distribution + 2 CloudWatch Alarms exist
    template.resource_count_is("AWS::StepFunctions::StateMachine", 1)
    template.resource_count_is("AWS::CloudFront::Distribution", 1)
    template.has_resource_properties(
        "AWS::CloudFront::ResponseHeadersPolicy",
        {
            "ResponseHeadersPolicyConfig": {
                "SecurityHeadersConfig": Match.object_like(
                    {
                        "ContentTypeOptions": {"Override": True},
                        "FrameOptions": {"FrameOption": "DENY", "Override": True},
                    }
                )
            }
        },
    )
    template.resource_count_is("AWS::CloudWatch::Alarm", 2)
