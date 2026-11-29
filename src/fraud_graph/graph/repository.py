from __future__ import annotations

from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from typing import Protocol

import duckdb
import pyarrow as pa

from fraud_graph.domain import (
    AccountTransaction,
    TransactionDirection,
    TransactionDirectionFilter,
    TransactionEvent,
)


class EventRepository(Protocol):
    def events_touching(
        self,
        account_ids: set[str],
        start_time: datetime,
        end_time: datetime,
    ) -> list[TransactionEvent]: ...


class InMemoryEventRepository:
    def __init__(self, events: list[TransactionEvent]) -> None:
        self._events = events

    def events_touching(
        self,
        account_ids: set[str],
        start_time: datetime,
        end_time: datetime,
    ) -> list[TransactionEvent]:
        return [
            event
            for event in self._events
            if start_time <= event.event_time_utc < end_time
            and (event.payer_account_id in account_ids or event.payee_account_id in account_ids)
        ]


class DuckDbParquetEventRepository:
    def __init__(self, transaction_glob: Path, max_rows_per_query: int = 50_000) -> None:
        self._transaction_glob = str(transaction_glob.resolve()).replace("'", "''")
        self._max_rows_per_query = max_rows_per_query

    def events_touching(
        self,
        account_ids: set[str],
        start_time: datetime,
        end_time: datetime,
    ) -> list[TransactionEvent]:
        if not account_ids:
            return []
        connection = duckdb.connect(database=":memory:")
        try:
            connection.register("requested_accounts", pa.table({"account_id": sorted(account_ids)}))
            rows = connection.execute(
                f"""
                SELECT
                    transaction_id,
                    payer_account_id,
                    payee_account_id,
                    event_time_utc,
                    amount
                FROM read_parquet('{self._transaction_glob}', hive_partitioning = true) tx
                WHERE event_time_utc >= ?
                  AND event_time_utc < ?
                  AND (
                    payer_account_id IN (SELECT account_id FROM requested_accounts)
                    OR payee_account_id IN (SELECT account_id FROM requested_accounts)
                  )
                ORDER BY event_time_utc DESC
                LIMIT ?
                """,
                [start_time, end_time, self._max_rows_per_query],
            ).fetchall()
        finally:
            connection.close()
        return [
            TransactionEvent(
                transaction_id=row[0],
                payer_account_id=row[1],
                payee_account_id=row[2],
                event_time_utc=row[3].astimezone(UTC),
                amount=Decimal(str(row[4])),
            )
            for row in rows
        ]


    def account_transactions(
        self,
        account_id: str,
        start_time: datetime,
        end_time: datetime,
        *,
        direction: TransactionDirectionFilter,
        channel: str | None,
        offset: int,
        limit: int,
    ) -> tuple[int, list[str], list[AccountTransaction]]:
        predicates = {
            "all": "(payer_account_id = $account OR payee_account_id = $account)",
            "incoming": "payee_account_id = $account AND payer_account_id <> $account",
            "outgoing": "payer_account_id = $account AND payee_account_id <> $account",
            "self": "payer_account_id = $account AND payee_account_id = $account",
        }
        parameters: dict[str, str | datetime | int] = {
            "account": account_id, "start": start_time, "end": end_time,
        }
        from_window = f"""
            FROM read_parquet('{self._transaction_glob}', hive_partitioning = true)
            WHERE event_time_utc >= $start AND event_time_utc < $end
              AND {predicates[direction]}
        """
        with duckdb.connect(database=":memory:") as connection:
            counts = connection.execute(
                f"SELECT channel_type, count(*) {from_window} GROUP BY channel_type", parameters
            ).fetchall()
            channels = sorted(key for key, _ in counts if key is not None)
            total = sum(count for key, count in counts if channel is None or channel == key)
            if offset >= total:
                return total, channels, []
            channel_predicate = "AND channel_type = $channel" if channel is not None else ""
            page_parameters = {**parameters, "limit": limit, "offset": offset}
            if channel is not None:
                page_parameters["channel"] = channel
            rows = connection.execute(
                f"""
                SELECT transaction_id, payer_account_id, payee_account_id, event_time_utc,
                       amount, channel_type, transaction_type, debit_credit_direction,
                       is_cross_region
                {from_window} {channel_predicate}
                ORDER BY event_time_utc DESC, transaction_id DESC
                LIMIT $limit OFFSET $offset
                """,
                page_parameters,
            ).fetchall()
        items: list[AccountTransaction] = []
        for tx_id, payer, payee, event_time, amount, tx_channel, tx_type, debit, cross in rows:
            tx_direction: TransactionDirection = "self" if payer == payee else (
                "outgoing" if payer == account_id else "incoming"
            )
            items.append(
                AccountTransaction(
                    transaction_id=tx_id,
                    payer_account_id=payer,
                    payee_account_id=payee,
                    event_time_utc=event_time.astimezone(UTC),
                    amount=amount,
                    direction=tx_direction,
                    counterparty_id=payee if payer == account_id else payer,
                    channel_type=tx_channel,
                    transaction_type=tx_type,
                    debit_credit_direction=debit,
                    is_cross_region=cross,
                )
            )
        return total, channels, items
