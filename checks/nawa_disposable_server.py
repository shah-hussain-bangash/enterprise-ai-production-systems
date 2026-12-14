"""Start a disposable NAWA test server on an ephemeral loopback port."""
import asyncio
import socket
import sys
import tempfile
import threading
from pathlib import Path

import uvicorn
from uae_ai.core.config import Settings
from uae_ai.main import create_app


async def main():
    with tempfile.TemporaryDirectory(prefix='zenith-nawa-test-') as directory:
        app = create_app(Settings(app_env='test', database_url=f'sqlite:///{Path(directory).as_posix()}/test.db', data_dir=Path(directory), seed_demo=True, auth_mode='demo'))
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.bind(('127.0.0.1', 0))
        sock.listen(128)
        server = uvicorn.Server(uvicorn.Config(app, log_config=None, access_log=False, lifespan='on'))
        task = asyncio.create_task(server.serve(sockets=[sock]))
        while not server.started:
            if task.done():
                await task
                raise RuntimeError('Disposable NAWA failed to start')
            await asyncio.sleep(.05)
        print(f'READY {sock.getsockname()[1]}', flush=True)
        def wait_for_stop():
            sys.stdin.readline()
            server.should_exit = True
        threading.Thread(target=wait_for_stop, daemon=True).start()
        await task
        sock.close()


if __name__ == '__main__':
    asyncio.run(main())
