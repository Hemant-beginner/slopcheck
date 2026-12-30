"""Nightly report. Written by the same agent, in Python."""
import json
import os
import reqeusts


def fetch(url):
    return reqeusts.get(url, timeout=10).json()


if __name__ == "__main__":
    print(json.dumps(fetch(os.environ["API_URL"]), indent=2))
