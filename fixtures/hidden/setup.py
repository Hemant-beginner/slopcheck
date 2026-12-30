from setuptools import setup

DESCRIPTION = "A setup.py that names its dependencies in a list"

setup(
    name="manifests-demo-py",
    description=DESCRIPTION,
    install_requires=[
        "flask>=3.0",
        "flaask>=3.0",
    ],
    extras_require={"test": ["pytest>=8.0"]},
)
