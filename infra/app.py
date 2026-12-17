#!/usr/bin/env python3
"""CDK entrypoint for Kohra (Asia Pacific Mumbai — ap-south-1)."""

from __future__ import annotations

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import aws_cdk as cdk

from infra.stack import KohraStack

app = cdk.App()
KohraStack(
    app,
    "KohraWinterFogStack",
    env=cdk.Environment(
        account=os.environ.get("CDK_DEFAULT_ACCOUNT"),
        region=os.environ.get("CDK_DEFAULT_REGION", "ap-south-1"),
    ),
)
app.synth()
