"""AWS CDK stack for Kohra (ap-south-1 Mumbai).

Resources provisioned:
- DynamoDB single-table (`KohraStateTable`) with PITR, TTL, and encryption
- Step Functions Standard state machine (`KohraEscalationWorkflow`)
- SNS alert topic (`KohraAlertsTopic`)
- ARM64 Python 3.13 API & Harvester Lambdas with Function URL and 14-day CloudWatch Logs
- EventBridge 15-minute rule warming North-India junction fog visibility
- Private S3 bucket (`BLOCK_ALL`, `enforce_ssl=True`) + CloudFront HTTPS distribution with security headers
- CloudWatch Alarms on Lambda errors and failed Step Functions executions
"""

from __future__ import annotations

from pathlib import Path

from aws_cdk import (
    CfnOutput,
    Duration,
    RemovalPolicy,
    Stack,
)
from aws_cdk import aws_cloudfront as cloudfront
from aws_cdk import aws_cloudfront_origins as origins
from aws_cdk import aws_cloudwatch as cw
from aws_cdk import aws_cloudwatch_actions as cw_actions
from aws_cdk import aws_dynamodb as dynamodb
from aws_cdk import aws_events as events
from aws_cdk import aws_events_targets as targets
from aws_cdk import aws_iam as iam
from aws_cdk import aws_lambda as _lambda
from aws_cdk import aws_logs as logs
from aws_cdk import aws_s3 as s3
from aws_cdk import aws_sns as sns
from aws_cdk import aws_stepfunctions as sfn
from constructs import Construct


class KohraStack(Stack):
    def __init__(self, scope: Construct, construct_id: str, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)

        # 1. Single-table DynamoDB with Point-in-Time Recovery & TTL
        self.state_table = dynamodb.Table(
            self,
            "KohraStateTable",
            billing_mode=dynamodb.BillingMode.PAY_PER_REQUEST,
            partition_key=dynamodb.Attribute(name="pk", type=dynamodb.AttributeType.STRING),
            sort_key=dynamodb.Attribute(name="sk", type=dynamodb.AttributeType.STRING),
            time_to_live_attribute="ttl",
            point_in_time_recovery_specification=dynamodb.PointInTimeRecoverySpecification(
                point_in_time_recovery_enabled=True
            ),
            encryption=dynamodb.TableEncryption.AWS_MANAGED,
            removal_policy=RemovalPolicy.DESTROY,
        )

        # 2. SNS Topic for operational alarms & consented passenger fog alerts
        self.alerts_topic = sns.Topic(
            self,
            "KohraAlertsTopic",
            display_name="Kohra Winter-Fog Rail Alerts",
        )

        # 3. Step Functions Standard State Machine for auditable junction escalation
        record_telemetry = sfn.Pass(
            self,
            "HarvestCorridorVisibility",
            comment="Correlate live Open-Meteo junction visibility with sighting age",
        )
        route_by_band = (
            sfn.Choice(self, "BranchBySurvivalState")
            .when(
                sfn.Condition.or_(
                    sfn.Condition.string_equals("$.state", "HIGH_MISS_RISK"),
                    sfn.Condition.string_equals("$.state", "MISSED_REROUTE_ACTIVE"),
                    sfn.Condition.string_equals("$.state", "TELEMETRY_UNTRUSTED"),
                ),
                sfn.Pass(
                    self,
                    "StageVerifiedOnwardFallbacks",
                    comment="Pre-stage verified junction onward trains under Cedar catalog policy",
                ),
            )
            .otherwise(
                sfn.Pass(
                    self,
                    "HoldCalmWatch",
                    comment="Connection holds within FOB margin — suppress unnecessary alerts",
                )
            )
        )

        self.escalation_sfn = sfn.StateMachine(
            self,
            "KohraEscalationWorkflow",
            definition_body=sfn.DefinitionBody.from_chainable(record_telemetry.next(route_by_band)),
            timeout=Duration.minutes(15),
            tracing_enabled=True,
        )

        # 4. Graviton2 (arm64) Python 3.13 API Lambda
        repo_root = Path(__file__).resolve().parents[1]
        api_log_group = logs.LogGroup(
            self,
            "KohraApiLogGroup",
            retention=logs.RetentionDays.TWO_WEEKS,
            removal_policy=RemovalPolicy.DESTROY,
        )

        self.api_fn = _lambda.Function(
            self,
            "KohraApiFunction",
            runtime=_lambda.Runtime.PYTHON_3_13,
            architecture=_lambda.Architecture.ARM_64,
            handler="kohra.api.handler",
            code=_lambda.Code.from_asset(str(repo_root / "src")),
            memory_size=512,
            timeout=Duration.seconds(25),
            log_group=api_log_group,
            tracing=_lambda.Tracing.ACTIVE,
            environment={
                "KOHRA_TABLE_NAME": self.state_table.table_name,
                "KOHRA_STATE_MACHINE_ARN": self.escalation_sfn.state_machine_arn,
                "KOHRA_ALERTS_TOPIC_ARN": self.alerts_topic.topic_arn,
                "KOHRA_ENABLE_BEDROCK": "true",
                "KOHRA_BEDROCK_MODEL_ID": "apac.amazon.nova-lite-v1:0",
            },
        )

        # Least-privilege grants
        self.state_table.grant_read_write_data(self.api_fn)
        self.escalation_sfn.grant_start_execution(self.api_fn)
        self.alerts_topic.grant_publish(self.api_fn)
        self.api_fn.add_to_role_policy(
            iam.PolicyStatement(
                sid="AllowBedrockNovaInferenceOnly",
                effect=iam.Effect.ALLOW,
                actions=["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"],
                resources=[
                    f"arn:aws:bedrock:{self.region}::foundation-model/amazon.nova-*",
                    f"arn:aws:bedrock:{self.region}:{self.account}:inference-profile/apac.amazon.nova-*",
                ],
            )
        )
        self.api_fn.add_to_role_policy(
            iam.PolicyStatement(
                sid="AllowPollyNeuralVoiceReadout",
                effect=iam.Effect.ALLOW,
                actions=["polly:SynthesizeSpeech"],
                resources=["*"],
            )
        )

        fn_url = self.api_fn.add_function_url(
            auth_type=_lambda.FunctionUrlAuthType.NONE,
            cors=_lambda.FunctionUrlCorsOptions(
                allowed_origins=["*"],
                allowed_methods=[_lambda.HttpMethod.ALL],
                allowed_headers=["*"],
            ),
        )

        # 5. EventBridge 15-min fog-visibility harvest warm rule
        harvest_rule = events.Rule(
            self,
            "KohraVisibilityHarvestSchedule",
            schedule=events.Schedule.rate(Duration.minutes(15)),
            description="Refresh live North-India rail junction fog visibility every 15 minutes",
        )
        harvest_rule.add_target(
            targets.LambdaFunction(
                self.api_fn,
                event=events.RuleTargetInput.from_object(
                    {
                        "version": "2.0",
                        "routeKey": "GET /api/v1/junctions/weather",
                        "rawPath": "/api/v1/junctions/weather",
                        "rawQueryString": "refresh=true",
                        "headers": {"host": "eventbridge.internal"},
                        "requestContext": {"http": {"method": "GET", "path": "/api/v1/junctions/weather"}},
                    }
                ),
            )
        )

        # 6. Private S3 Bucket + CloudFront HTTPS distribution with strict security headers
        self.site_bucket = s3.Bucket(
            self,
            "KohraConsoleBucket",
            block_public_access=s3.BlockPublicAccess.BLOCK_ALL,
            enforce_ssl=True,
            encryption=s3.BucketEncryption.S3_MANAGED,
            removal_policy=RemovalPolicy.DESTROY,
            auto_delete_objects=True,
        )

        sec_headers = cloudfront.ResponseHeadersPolicy(
            self,
            "KohraSecurityHeaders",
            security_headers_behavior=cloudfront.ResponseSecurityHeadersBehavior(
                strict_transport_security=cloudfront.ResponseHeadersStrictTransportSecurity(
                    access_control_max_age=Duration.days(365),
                    include_subdomains=True,
                    override=True,
                ),
                content_type_options=cloudfront.ResponseHeadersContentTypeOptions(override=True),
                frame_options=cloudfront.ResponseHeadersFrameOptions(
                    frame_option=cloudfront.HeadersFrameOption.DENY,
                    override=True,
                ),
                referrer_policy=cloudfront.ResponseHeadersReferrerPolicy(
                    referrer_policy=cloudfront.HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
                    override=True,
                ),
            ),
        )

        api_origin = origins.FunctionUrlOrigin(fn_url)
        s3_origin = origins.S3BucketOrigin.with_origin_access_control(self.site_bucket)

        self.distribution = cloudfront.Distribution(
            self,
            "KohraConsoleDistribution",
            default_root_object="index.html",
            default_behavior=cloudfront.BehaviorOptions(
                origin=s3_origin,
                viewer_protocol_policy=cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
                response_headers_policy=sec_headers,
            ),
            additional_behaviors={
                "/api/*": cloudfront.BehaviorOptions(
                    origin=api_origin,
                    viewer_protocol_policy=cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
                    cache_policy=cloudfront.CachePolicy.CACHING_DISABLED,
                    origin_request_policy=cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
                    allowed_methods=cloudfront.AllowedMethods.ALLOW_ALL,
                    response_headers_policy=sec_headers,
                )
            },
            error_responses=[
                cloudfront.ErrorResponse(
                    http_status=403,
                    response_http_status=200,
                    response_page_path="/index.html",
                    ttl=Duration.seconds(0),
                ),
                cloudfront.ErrorResponse(
                    http_status=404,
                    response_http_status=200,
                    response_page_path="/index.html",
                    ttl=Duration.seconds(0),
                ),
            ],
        )

        # 7. Operational CloudWatch Alarms -> SNS
        api_err_alarm = self.api_fn.metric_errors(period=Duration.minutes(5)).create_alarm(
            self,
            "KohraApiErrorsAlarm",
            threshold=1,
            evaluation_periods=1,
            treat_missing_data=cw.TreatMissingData.NOT_BREACHING,
        )
        api_err_alarm.add_alarm_action(cw_actions.SnsAction(self.alerts_topic))

        sfn_fail_alarm = self.escalation_sfn.metric_failed(period=Duration.minutes(5)).create_alarm(
            self,
            "KohraWorkflowFailedAlarm",
            threshold=1,
            evaluation_periods=1,
            treat_missing_data=cw.TreatMissingData.NOT_BREACHING,
        )
        sfn_fail_alarm.add_alarm_action(cw_actions.SnsAction(self.alerts_topic))

        CfnOutput(self, "CloudFrontConsoleUrl", value=f"https://{self.distribution.distribution_domain_name}")
        CfnOutput(self, "ApiFunctionUrl", value=fn_url.url)
        CfnOutput(self, "StateTableName", value=self.state_table.table_name)
        CfnOutput(self, "StateMachineArn", value=self.escalation_sfn.state_machine_arn)
        CfnOutput(self, "ConsoleBucketName", value=self.site_bucket.bucket_name)
