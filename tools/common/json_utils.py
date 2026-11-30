"""嚴格 JSON 讀取與解析輔助工具（拒絕 NaN / Infinity 等非標準常數）。"""
import json
from pathlib import Path


def _reject_non_json_constant(value):
    raise ValueError(f'Non-JSON numeric constant: {value}')


def strict_json(text, *, object_pairs_hook=None):
    """解析 JSON 字串，拒絕 NaN / Infinity / -Infinity。"""
    return json.loads(
        text,
        parse_constant=_reject_non_json_constant,
        object_pairs_hook=object_pairs_hook,
    )


def read_strict_json(path, expected_type=None, *, encoding='utf-8', object_pairs_hook=None):
    """從檔案讀取並解析嚴格 JSON，可選驗證頂層型別。"""
    path = Path(path)
    try:
        value = strict_json(
            path.read_text(encoding=encoding),
            object_pairs_hook=object_pairs_hook,
        )
    except (OSError, ValueError) as exc:
        raise ValueError(f'Cannot read JSON {path}: {exc}') from exc
    if expected_type is not None and not isinstance(value, expected_type):
        raise ValueError(
            f'Invalid JSON structure in {path}: expected {expected_type.__name__}'
        )
    return value
