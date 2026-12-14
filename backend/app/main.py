"""HTTP and WebSocket API. Run with: uvicorn backend.app.main:app"""

import asyncio
import csv
import io
import json
from contextlib import asynccontextmanager
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, Query, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .config import Config
from .devices.client import ProtocolError
from .devices.manager import ConnectRefused, DeviceUnavailable
from .devices.transport import SerialTransport, TransportError, discover_ports
from .hub import Hub, for_role
from .platform import Platform
from .security.rbac import Principal
from .services import analytics
from .services.attacks import ATTACKS
from .services.audit import FIELDS
from .services.auth import ABSOLUTE_S, AuthError

COOKIE = "axiom_session"
Password = Annotated[str, Field(max_length=256)]
Role = Literal["admin", "operator", "guest"]
Version = Literal[1, 2, 3]


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Credentials(Body):
    username: str = Field(max_length=64)
    password: Password


class Confirm(Body):
    password: Password


class PasswordChange(Body):
    current: Password
    new: Password


class NewUser(Credentials):
    role: Role


class UserChange(Body):
    role: Role | None = None
    active: bool | None = None
    password: Password | None = None


class Command(Body):
    command: str = Field(max_length=256)


class VersionChange(Body):
    version: Version
    password: Password | None = None


class Connect(Body):
    port: str = Field(max_length=64)
    demo_profile: bool = False
    provision: bool = False
    password: Password | None = None


class Calibration(Body):
    us_closed: int = Field(ge=1000, le=2000)  # the range tested on the hardware
    us_open: int = Field(ge=1000, le=2000)


class Reason(Body):
    reason: str = Field("manual emergency stop", max_length=120)


class RuleChange(Body):
    threshold: int | None = Field(None, ge=1, le=100)
    window_s: int | None = Field(None, ge=5, le=3600)
    lockdown: bool | None = None
    enabled: bool | None = None


class OperatorLimit(Body):
    operator_max: int = Field(ge=0, le=90)


class AttackRun(Body):
    attack: str = Field(max_length=32)
    version: Version = 3
    live: bool = False
    start_angle: int = Field(0, ge=0, le=90)  # where the sandbox valve stands before the attack


class AuditFilter(Body):
    search: str = Field("", max_length=100)
    category: str = Field("", max_length=32)
    severity: str = Field("", max_length=10)
    source: str = Field("", max_length=16)
    result: str = Field("", max_length=16)
    actor: str = Field("", max_length=64)
    before: int | None = None


Filter = Annotated[AuditFilter, Query()]


# ---- dependencies ----
def platform(request: Request) -> Platform:
    return request.app.state.platform


P = Annotated[Platform, Depends(platform)]


def visitor(request: Request, p: P) -> Principal | None:
    return p.auth.resolve(request.cookies.get(COOKIE))


Visitor = Annotated[Principal | None, Depends(visitor)]


def allow(permission: str):
    def check(request: Request, p: P, who: Visitor) -> Principal:
        if not who:
            raise AuthError(401, "Log in to continue.")
        if not who.can(permission):
            p.audit.record("access_denied", severity="medium", source=p.devices.mode, actor=who.username, result="rejected",
                           command=f"{request.method} {request.url.path}", layer="Role authorization",
                           reason=f"the {who.role} role lacks the {permission} permission")
            raise AuthError(403, "Your role does not allow this.")
        return who
    return Depends(check)


Viewer = Annotated[Principal, allow("view")]
Operator = Annotated[Principal, allow("lockdown")]
Tester = Annotated[Principal, allow("attack")]
Auditor = Annotated[Principal, allow("audit")]
Admin = Annotated[Principal, allow("admin")]


def start_session(p: Platform, request: Request, response: Response, c: Credentials) -> dict:
    token, who = p.auth.login(c.username, c.password, request.headers.get("user-agent", ""))
    # No Secure flag: the platform is served over plain HTTP on localhost only.
    response.set_cookie(COOKIE, token, max_age=ABSOLUTE_S, httponly=True, samesite="strict", path="/")
    return {"username": who.username, "role": who.role}


def create_app(config: Config | None = None, open_serial=SerialTransport) -> FastAPI:
    config = config or Config()
    hub = Hub()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        hub.start()
        app.state.platform = await run_in_threadpool(Platform, config, hub.publish, open_serial)
        yield
        await run_in_threadpool(app.state.platform.close)

    app = FastAPI(title="AXIOM", description="Secure Industrial Control Systems and Cyberattack Simulation Platform", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    # Rejects other Host names, which stops DNS-rebinding pages from reaching the local API.
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])

    @app.middleware("http")
    async def protect(request: Request, call_next):
        # Cookies ignore ports, so another local web app counts as "same site": check the origin itself.
        if request.method not in ("GET", "HEAD") and request.headers.get("origin") not in config.allowed_origins:
            return JSONResponse({"detail": "Request came from an unexpected origin."}, 403)
        response: Response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
            "connect-src 'self' ws://localhost:* ws://127.0.0.1:*; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    # ---- errors ----
    @app.exception_handler(AuthError)
    async def _auth_error(_, e: AuthError):
        return JSONResponse({"detail": e.message}, e.status, {"Retry-After": str(e.retry_after)} if e.retry_after else None)

    @app.exception_handler(ConnectRefused)
    async def _refused(_, e: ConnectRefused):
        return JSONResponse({"detail": str(e), "code": e.code}, 409)

    @app.exception_handler(DeviceUnavailable)
    @app.exception_handler(TransportError)
    async def _unavailable(_, e: Exception):
        return JSONResponse({"detail": f"Device problem: {e}"}, 502 if isinstance(e, ProtocolError) else 503)

    @app.exception_handler(RequestValidationError)
    async def _invalid(_, e: RequestValidationError):
        # The default handler echoes the input back, which could include a password.
        first = e.errors()[0]
        return JSONResponse({"detail": f"{'.'.join(map(str, first['loc'][1:])) or 'request'}: {first['msg']}"}, 422)

    account_routes(app)
    control_routes(app, hub)
    device_routes(app, open_serial)
    attack_routes(app)
    audit_routes(app)
    live_route(app, config, hub)
    frontend_route(app, config)  # last: it answers every remaining path
    return app


def account_routes(app: FastAPI) -> None:
    @app.get("/api/me")
    def me(p: P, who: Visitor):
        return {"needs_setup": not p.auth.has_users(), "user": {"username": who.username, "role": who.role} if who else None}

    @app.post("/api/setup")
    def setup(p: P, request: Request, response: Response, c: Credentials):
        p.auth.create_first_admin(c.username, c.password)
        return start_session(p, request, response, c)

    @app.post("/api/login")
    def login(p: P, request: Request, response: Response, c: Credentials):
        return start_session(p, request, response, c)

    @app.post("/api/logout")
    def logout(p: P, who: Viewer, response: Response):
        p.auth.logout(who)
        response.delete_cookie(COOKIE, path="/")
        return {}

    @app.post("/api/me/password")
    def change_password(p: P, who: Viewer, c: PasswordChange):
        p.auth.change_own_password(who, c.current, c.new)
        return {}

    @app.get("/api/users")
    def users(p: P, _: Admin):
        return p.auth.users()

    @app.post("/api/users")
    def create_user(p: P, who: Admin, c: NewUser):
        return p.auth.create_user(who, c.username, c.password, c.role)

    @app.patch("/api/users/{user_id}")
    def update_user(p: P, who: Admin, user_id: int, c: UserChange):
        return p.auth.update_user(who, user_id, c.role, c.active, c.password)

    @app.get("/api/sessions")
    def sessions(p: P, who: Admin):
        return [s | {"current": s["id"] == who.session_id} for s in p.auth.sessions()]

    @app.delete("/api/sessions/{session_id}")
    def end_session(p: P, who: Admin, session_id: str):
        p.auth.revoke_session(who, session_id)
        return {}


def control_routes(app: FastAPI, hub: Hub) -> None:
    @app.get("/api/state")
    def state(p: P, _: Viewer):
        return p.snapshot()

    @app.get("/api/events")
    def events(p: P, who: Viewer):
        return [for_role(e, who) for e in p.audit.query(limit=60)]

    @app.post("/api/valve")
    def valve(p: P, who: Visitor, c: Command):
        # Deliberately open to visitors: the active security version decides whether a login is needed.
        result = p.control.submit(who, c.command)
        return JSONResponse(result.public(), result.status)

    @app.post("/api/lockdown")
    def engage(p: P, who: Operator, c: Reason):
        p.lockdown.engage(who.username, c.reason)
        return p.lockdown.state

    @app.post("/api/lockdown/release")
    def release(p: P, who: Admin, c: Confirm):
        p.auth.confirm_password(who, c.password, "release lockdown")
        p.lockdown.release(who.username)
        return p.lockdown.state

    @app.post("/api/version")
    def version(p: P, who: Admin, c: VersionChange):
        p.set_version(who, c.version, c.password)
        return p.snapshot()

    @app.put("/api/operator-limit")
    def operator_limit(p: P, who: Admin, c: OperatorLimit):
        p.store.set("operator_max", c.operator_max)
        p.audit.record("config", severity="low", actor=who.username, command=f"operator limit {c.operator_max} degrees")
        hub.publish("state", {})
        return p.snapshot()


def device_routes(app: FastAPI, open_serial) -> None:
    @app.get("/api/device/ports")
    def ports(_: Admin):
        return discover_ports()

    @app.get("/api/device/log")
    def serial_log(p: P, _: Admin):
        return list(p.devices.serial_log)

    @app.post("/api/device/connect")
    def connect(p: P, who: Admin, c: Connect):
        if c.demo_profile or c.provision:
            purpose = "connect with reduced protection" if c.demo_profile else "provision device"
            p.auth.confirm_password(who, c.password or "", purpose)
        if open_serial is SerialTransport and c.port not in {x["device"] for x in discover_ports()}:
            raise AuthError(404, "That port is no longer available.")
        if c.demo_profile:
            p.audit.record("config", severity="high", source="live", actor=who.username, command="allow demonstration profile")
        p.attacks.disarm()
        p.devices.connect_live(c.port, allow_demo=c.demo_profile, provision=c.provision)
        return p.snapshot()

    @app.post("/api/device/disconnect")
    def disconnect(p: P, _: Admin):
        p.attacks.disarm()
        p.devices.disconnect()
        return p.snapshot()

    @app.post("/api/device/simulation")
    def simulation(p: P, _: Admin):
        p.attacks.disarm()
        p.devices.use_simulation(p.store.get("version", 3))
        return p.snapshot()

    @app.post("/api/device/calibration")
    def calibrate(p: P, who: Admin, c: Calibration):
        if p.devices.version != 3:
            raise AuthError(409, "Only V3 firmware can be calibrated from here. For V1 and V2, edit the sketch.")
        if not p.devices.command(f"CAL {c.us_closed} {c.us_open}").ok:
            raise AuthError(422, "The device refused these values. The two pulses must differ by at least 200 µs.")
        p.audit.record("config", severity="medium", source=p.devices.mode, actor=who.username,
                       command=f"calibrate servo {c.us_closed} {c.us_open}")
        return {}


def attack_routes(app: FastAPI) -> None:
    @app.get("/api/attacks")
    def attack_list(p: P, who: Tester):
        return {"attacks": p.attacks.catalogue(), "armed_seconds": p.attacks.armed_for(who), "comparison": p.store.get("comparison")}

    @app.post("/api/attacks/run")
    def attack_run(p: P, who: Tester, c: AttackRun):
        if c.attack not in ATTACKS:
            raise AuthError(404, "Unknown attack.")
        return p.attacks.run(c.attack, c.version, who, c.live, c.start_angle)

    @app.post("/api/attacks/arm")
    def arm(p: P, who: Admin, c: Confirm):
        p.auth.confirm_password(who, c.password, "activate hardware tests")
        return {"armed_seconds": p.attacks.arm(who)}

    @app.post("/api/attacks/disarm")
    def disarm(p: P, _: Admin):
        p.attacks.disarm()
        return {"armed_seconds": 0}

    @app.post("/api/attacks/compare")
    def compare(p: P, who: Tester):
        result = p.attacks.compare(who)
        p.store.set("comparison", result)
        return result


def audit_routes(app: FastAPI) -> None:
    @app.get("/api/alerts")
    def alerts(p: P, _: Viewer):
        return p.alerts()

    @app.post("/api/alerts/{alert_id}/acknowledge")
    def acknowledge(p: P, who: Operator, alert_id: int):
        return p.acknowledge(who, alert_id)

    @app.get("/api/rules")
    def rules(p: P, _: Viewer):
        return p.detector.rules()

    @app.put("/api/rules")
    def update_rules(p: P, who: Admin, c: dict[str, RuleChange]):
        p.update_rules(who, {k: v.model_dump() for k, v in c.items()})
        return p.detector.rules()

    @app.get("/api/analytics")
    def analytics_summary(p: P, _: Viewer, hours: Literal["1", "24", "168"] = "24"):
        return analytics.summary(p.db, int(hours)) | {"comparison": p.store.get("comparison")}

    @app.get("/api/audit")
    def audit(p: P, _: Auditor, f: Filter):
        return {"events": p.audit.query(**f.model_dump()), "categories": p.audit.categories()}

    @app.get("/api/audit/verify")
    def audit_verify(p: P, _: Auditor):
        return p.audit.verify()

    @app.get("/api/audit/export/{kind}")
    def audit_export(p: P, who: Admin, kind: Literal["csv", "json"], f: Filter):
        events = p.audit.query(**f.model_dump(), limit=None)
        p.audit.record("audit", actor=who.username, command=f"export {kind}", reason=f"{len(events)} events")
        headers = {"Content-Disposition": f'attachment; filename="axiom-audit.{kind}"'}
        if kind == "json":
            return Response(json.dumps(events, indent=1), media_type="application/json", headers=headers)
        out = io.StringIO()
        writer = csv.writer(out)
        writer.writerow(["id", *FIELDS, "hash"])
        for e in events:
            row = [e["id"], *(json.dumps(e[k]) if k == "detail" else e[k] for k in FIELDS), e["hash"]]
            # Logged text comes from attackers: stop spreadsheets from running it as a formula.
            writer.writerow([f"'{v}" if isinstance(v, str) and v[:1] in ("=", "+", "-", "@") else v for v in row])
        return Response(out.getvalue(), media_type="text/csv", headers=headers)


def live_route(app: FastAPI, config: Config, hub: Hub) -> None:
    @app.websocket("/ws")
    async def live(ws: WebSocket):
        p: Platform = ws.app.state.platform
        token = ws.cookies.get(COOKIE)
        who = await run_in_threadpool(p.auth.resolve, token, False)
        if ws.headers.get("origin") not in config.allowed_origins or not who:
            await ws.close(4401)
            return
        await ws.accept()
        queue = hub.join(who)

        async def send_all():
            clock = asyncio.get_running_loop().time
            checked = clock()
            message = {"topic": "state", "data": {}}
            while True:
                if clock() - checked >= 5:
                    # A logged-out, disabled or re-assigned user must not keep listening.
                    if await run_in_threadpool(p.auth.resolve, token, False) != who:
                        await ws.close(4401)
                        return
                    checked = clock()
                if message["topic"] == "state":
                    message = {"topic": "state", "data": await run_in_threadpool(p.snapshot)}
                await ws.send_json(message)
                try:
                    message = await asyncio.wait_for(queue.get(), 5)
                except TimeoutError:
                    message = {"topic": "state", "data": {}}  # the threat level decays with time

        sender = asyncio.create_task(send_all())
        try:
            while True:
                await ws.receive_text()  # nothing is expected; this notices the browser leaving
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            hub.leave(queue)
            sender.cancel()


def frontend_route(app: FastAPI, config: Config) -> None:
    @app.get("/{path:path}")
    def frontend(path: str):
        if path.startswith("api/"):
            return JSONResponse({"detail": "Not found."}, 404)
        root = config.frontend_dist.resolve()
        file = (root / path).resolve()
        if path and file.is_file() and file.is_relative_to(root):
            return FileResponse(file)
        if not (root / "index.html").is_file():
            return JSONResponse({"detail": "The interface is not built yet. Run scripts/setup.ps1."}, 503)
        return FileResponse(root / "index.html", headers={"Cache-Control": "no-cache"})


app = create_app()
