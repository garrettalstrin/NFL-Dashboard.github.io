import json
import pathlib
import sys

import pytest

HERE = pathlib.Path(__file__).parent
sys.path.insert(0, str(HERE.parent / "app"))


@pytest.fixture
def load():
    return lambda name: json.loads((HERE / "fixtures" / (name + ".json")).read_text("utf-8"))
