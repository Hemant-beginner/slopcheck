import json
import os
import reqeusts
from datetime import datetime


def fetch(url):
    return reqeusts.get(url).json()


if __name__ == "__main__":
    print(json.dumps(fetch(os.environ["API_URL"])))
