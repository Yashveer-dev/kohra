"""Run Kohra locally against an in-process AWS `moto` DynamoDB & Step Functions sandbox.

Zero AWS credentials required for local evaluation (`python -m kohra.local`),
while exercising the exact same boto3 DynamoDB & Cedar production code paths.
"""

from __future__ import annotations

import os


def main() -> None:
    os.environ.setdefault("AWS_DEFAULT_REGION", "ap-south-1")
    os.environ.setdefault("AWS_REGION", "ap-south-1")
    os.environ.setdefault("AWS_ACCESS_KEY_ID", "testing")
    os.environ.setdefault("AWS_SECRET_ACCESS_KEY", "testing")
    os.environ.setdefault("KOHRA_TABLE_NAME", "KohraStateTable")
    os.environ.setdefault("KOHRA_AUTO_CREATE_TABLE", "true")

    import uvicorn
    from moto import mock_aws

    mock = mock_aws()
    mock.start()

    from kohra.store import KohraStore

    KohraStore().ensure_table_exists()
    port = int(os.environ.get("PORT", "8000"))
    print(f"Kohra Night-Board + in-process AWS moto running at http://localhost:{port}")
    uvicorn.run("kohra.api:app", host="127.0.0.1", port=port, reload=False)


if __name__ == "__main__":
    main()
