import logging

import uvicorn

from .app import YanOS
from .config import load


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    # httpx/httpcore log full request URLs at INFO — Bot API URLs contain the token.
    for noisy in ("httpx", "httpcore", "websockets"):
        logging.getLogger(noisy).setLevel(logging.WARNING)
    cfg = load()
    uvicorn.run(YanOS(cfg), host="127.0.0.1", port=cfg.listen_port, ws="wsproto", lifespan="on",
                proxy_headers=False, server_header=False, access_log=False, log_level="info")


if __name__ == "__main__":
    main()
