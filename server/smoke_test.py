"""quick in-process check that the server plans a sane action from a sanitized
context. run: .venv/Scripts/python.exe smoke_test.py"""

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def main() -> None:
    health = client.get("/health").json()
    print("health:", health)

    ctx = {
        "task": "escalate the current anomaly",
        "url": "http://localhost:5180/",
        "viewport": {"width": 1280, "height": 800},
        "elements": [
            {"id": "e1", "text": "<PERSON_1>", "rect": {"x": 0, "y": 0, "width": 10, "height": 10}, "role": "text"},
            {"id": "e2", "text": "Acknowledge", "rect": {"x": 0, "y": 0, "width": 10, "height": 10}, "role": "button", "selector": "#btn-ack"},
            {"id": "e3", "text": "Escalate", "rect": {"x": 0, "y": 0, "width": 10, "height": 10}, "role": "button", "selector": "#btn-escalate"},
        ],
    }
    resp = client.post("/agent/act", json=ctx).json()
    print("act:", resp)

    action = resp["action"]
    assert action["type"] == "click", action
    assert action["selector"] == "#btn-escalate", action
    print("\nPASS: server planned click on #btn-escalate via", resp["engine"])


if __name__ == "__main__":
    main()
