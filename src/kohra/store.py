"""Single-table Amazon DynamoDB store for Kohra.

Stores:
- `WEATHER#<JUNCTION>` / `LATEST` : Live Open-Meteo visibility cache (with TTL)
- `JOURNEY#<ID>` / `STATE`        : Active journey state, hysteresis memory & locked fallback
- `AUDIT#CEDAR` / `<TS>#<UUID>`   : Immutable Cedar ALLOW/DENY decision ledger for the Safety tab

Uses conditional expressions for atomic idempotent transitions and runs identically
against real AWS DynamoDB (`ap-south-1`) or in-process `moto` during local/CI execution.
"""

from __future__ import annotations

import os
import time
import uuid
from decimal import Decimal
from typing import Any

import boto3
from botocore.exceptions import ClientError


def _to_ddb(val: Any) -> Any:
    if isinstance(val, float):
        return Decimal(str(round(val, 6)))
    if isinstance(val, dict):
        return {k: _to_ddb(v) for k, v in val.items()}
    if isinstance(val, list):
        return [_to_ddb(v) for v in val]
    return val


def _from_ddb(val: Any) -> Any:
    if isinstance(val, Decimal):
        return int(val) if val == int(val) else float(val)
    if isinstance(val, dict):
        return {k: _from_ddb(v) for k, v in val.items()}
    if isinstance(val, list):
        return [_from_ddb(v) for v in val]
    return val


class KohraStore:
    def __init__(self, table_name: str | None = None, region_name: str | None = None) -> None:
        self.table_name = table_name or os.environ.get("KOHRA_TABLE_NAME", "KohraStateTable")
        self.region_name = region_name or os.environ.get("AWS_REGION", "ap-south-1")
        self._ddb = boto3.resource("dynamodb", region_name=self.region_name)
        self._table = self._ddb.Table(self.table_name)

    def ensure_table_exists(self) -> None:
        """Create table automatically when running locally against moto/LocalStack."""
        client = self._ddb.meta.client
        try:
            client.describe_table(TableName=self.table_name)
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") != "ResourceNotFoundException":
                raise
            client.create_table(
                TableName=self.table_name,
                KeySchema=[
                    {"AttributeName": "pk", "KeyType": "HASH"},
                    {"AttributeName": "sk", "KeyType": "RANGE"},
                ],
                AttributeDefinitions=[
                    {"AttributeName": "pk", "AttributeType": "S"},
                    {"AttributeName": "sk", "AttributeType": "S"},
                ],
                BillingMode="PAY_PER_REQUEST",
            )

    def put_junction_weather(self, junction_code: str, payload: dict[str, Any], ttl_sec: int = 900) -> None:
        now_epoch = int(time.time())
        item = {
            "pk": f"WEATHER#{junction_code.upper()}",
            "sk": "LATEST",
            "ttl": now_epoch + ttl_sec,
            "updated_epoch": now_epoch,
            "payload": _to_ddb(payload),
        }
        self._table.put_item(Item=item)

    def get_junction_weather(self, junction_code: str, max_age_sec: int = 900) -> dict[str, Any] | None:
        res = self._table.get_item(Key={"pk": f"WEATHER#{junction_code.upper()}", "sk": "LATEST"})
        item = res.get("Item")
        if not item:
            return None
        if int(time.time()) - int(item.get("updated_epoch", 0)) > max_age_sec:
            return None
        return _from_ddb(item["payload"])

    def get_journey(self, journey_id: str) -> dict[str, Any] | None:
        res = self._table.get_item(Key={"pk": f"JOURNEY#{journey_id}", "sk": "STATE"})
        item = res.get("Item")
        return _from_ddb(item) if item else None

    def upsert_journey_evaluation(
        self,
        journey_id: str,
        inp_dict: dict[str, Any],
        verdict_dict: dict[str, Any],
        alert_consent: bool = False,
    ) -> dict[str, Any]:
        now_epoch = int(time.time())
        existing = self.get_journey(journey_id)
        version = int(existing.get("version", 0)) + 1 if existing else 1
        locked_fallback = existing.get("locked_fallback") if existing else None

        item = {
            "pk": f"JOURNEY#{journey_id}",
            "sk": "STATE",
            "journey_id": journey_id,
            "state": verdict_dict["state"],
            "version": version,
            "alert_consent": alert_consent,
            "locked_fallback": _to_ddb(locked_fallback) if locked_fallback else None,
            "input": _to_ddb(inp_dict),
            "verdict": _to_ddb(verdict_dict),
            "updated_epoch": now_epoch,
            "ttl": now_epoch + 7 * 86400,
        }
        self._table.put_item(Item=item)
        return _from_ddb(item)

    def lock_fallback_atomic(self, journey_id: str, fallback_train: dict[str, Any], raw_quote: str) -> dict[str, Any]:
        """Atomically lock a passenger-confirmed fallback train once (`attribute_not_exists` / null check).

        Prevents race-condition double-locking across retries or concurrent tabs.
        """
        now_epoch = int(time.time())
        lock_record = {
            "train_no": fallback_train["train_no"],
            "train_name": fallback_train["train_name"],
            "platform": fallback_train["platform"],
            "passenger_quote": raw_quote,
            "locked_epoch": now_epoch,
        }
        try:
            res = self._table.update_item(
                Key={"pk": f"JOURNEY#{journey_id}", "sk": "STATE"},
                UpdateExpression="SET locked_fallback = :lf, updated_epoch = :ts",
                ConditionExpression="attribute_exists(pk) AND (attribute_not_exists(locked_fallback) OR locked_fallback = :null_val)",
                ExpressionAttributeValues={
                    ":lf": _to_ddb(lock_record),
                    ":ts": now_epoch,
                    ":null_val": None,
                },
                ReturnValues="ALL_NEW",
            )
            return _from_ddb(res["Attributes"])
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                raise ValueError("Fallback reroute already atomically locked or journey missing.") from exc
            raise

    def record_cedar_audit(self, decision_dict: dict[str, Any]) -> dict[str, Any]:
        now_ms = int(time.time() * 1000)
        sk = f"{now_ms}#{uuid.uuid4().hex[:8]}"
        item = {
            "pk": "AUDIT#CEDAR",
            "sk": sk,
            "ttl": int(time.time()) + 14 * 86400,
            "decision": _to_ddb(decision_dict),
        }
        self._table.put_item(Item=item)
        return decision_dict

    def list_cedar_audits(self, limit: int = 25) -> list[dict[str, Any]]:
        from boto3.dynamodb.conditions import Key

        res = self._table.query(
            KeyConditionExpression=Key("pk").eq("AUDIT#CEDAR"),
            ScanIndexForward=False,
            Limit=limit,
        )
        return [_from_ddb(it["decision"]) for it in res.get("Items", [])]
