"""mutmut configuration for CycleCare (بند 44).

Run:  mutmut run
Report: mutmut results
"""
from pathlib import Path

# Only mutate application code, not tests or tools.
paths_to_mutate = ["app/"]
tests_dir = "tests/"
runner = "python -m pytest -q -x -p no:cacheprovider"
# Skip slow/integration-heavy tests during mutation runs.
pytest_add_cli_args_test_selection = ["-k", "not slow and not load"]