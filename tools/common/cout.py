"""Re-export azucout from PyPI so existing tools.common.cout imports keep working."""
from azucout import Cout, cout, styled

__all__ = ["Cout", "cout", "styled"]
