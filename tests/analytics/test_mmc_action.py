from __future__ import annotations

import numpy as np
import pandas as pd

from analyzers.mmc.mmc_adapter import MMCAnalyzer


def _synthetic_ohlcv(n: int = 240) -> pd.DataFrame:
    idx = pd.date_range("2025-01-01", periods=n, freq="15min")
    trend = np.linspace(100, 112, n)
    wave = np.sin(np.linspace(0, 12 * np.pi, n)) * 1.4
    close = trend + wave
    open_ = close - np.sin(np.linspace(0, 10 * np.pi, n)) * 0.4
    high = np.maximum(open_, close) + 0.6
    low = np.minimum(open_, close) - 0.6
    volume = np.full(n, 1000.0)
    return pd.DataFrame(
        {"open": open_, "high": high, "low": low, "close": close, "volume": volume},
        index=idx,
    )


class TestMMCActionLayer:
    def test_analyze_emits_action_and_confidence(self):
        analyzer = MMCAnalyzer(symbol="TEST", period="1mo", interval="15m")
        result = analyzer.analyze(_synthetic_ohlcv())

        assert result.action in {"BUY", "SELL", "HOLD", "WAIT"}
        assert 0.0 <= result.confidence <= 1.0
        assert result.action_reason
        assert result.bias in {"BULLISH", "BEARISH", "NEUTRAL"}

        payload = result.to_dict()
        assert payload["action"] == result.action
        assert payload["confidence"] == result.confidence
        assert payload["action_reason"] == result.action_reason

    def test_strong_bullish_setup_becomes_buy(self):
        action, confidence, reason = MMCAnalyzer._decide_action(
            upside=80, downside=0, bias="BULLISH",
            ob_upside=40, ob_downside=0, pat_upside=20, pat_downside=0,
            eqh_count=4, eql_count=0,
        )
        assert action == "BUY"
        assert confidence >= 0.55
        assert "bullish order block" in reason

    def test_weak_setup_waits(self):
        action, confidence, _ = MMCAnalyzer._decide_action(
            upside=10, downside=5, bias="BULLISH",
            ob_upside=0, ob_downside=0, pat_upside=0, pat_downside=0,
            eqh_count=0, eql_count=0,
        )
        assert action == "WAIT"
        assert confidence < 0.55

    def test_fallback_result_is_wait(self):
        analyzer = MMCAnalyzer(symbol="TEST")
        result = analyzer._fallback_result("no data")
        assert result.action == "WAIT"
        assert result.confidence == 0.0
        assert "no data" in result.action_reason
