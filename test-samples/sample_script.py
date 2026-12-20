#!/usr/bin/env python3
"""Sample script for testing LiveEdit live preview, editing, and sandbox execution."""

from dataclasses import dataclass
from typing import List


@dataclass
class SignalMetric:
    name: str
    snr_db: float
    ber: float


def summarize_metrics(metrics: List[SignalMetric]) -> str:
    lines = ["=== Experiment Summary ==="]
    for item in metrics:
        status = "PASS" if item.ber < 1e-3 else "CHECK"
        lines.append(f"- {item.name}: SNR={item.snr_db:.1f} dB, BER={item.ber:.2e} [{status}]")
    return "\n".join(lines)


if __name__ == "__main__":
    samples = [
        SignalMetric("BPSK", 10.0, 3.8e-6),
        SignalMetric("QPSK", 8.5, 4.2e-4),
    ]
    print(summarize_metrics(samples))
