# BoundaryLab Phase 5B — Independent Application Validation

## Target Application

| Field | Value |
|---|---|
| Name | Microblog (Flask Mega-Tutorial companion) |
| Repository | https://github.com/miguelgrinberg/microblog |
| License | MIT (Copyright © 2017 Miguel Grinberg) |
| Exact commit | `a975ef64864354867c88e0ed3a17ba7d17dca752` |
| Language | Python 3.12 / Flask 3.0 / Flask-Login 0.6.3 / SQLite |

## Private Marker — Scope and Authorization

**Feature used:** Private direct messaging (`/messages` inbox).

**Accounts:** Three synthetic accounts — alice, bob, and charlie — created
solely for this test with no real personal data. Charlie sends one private
message to alice (`MARKER-MSG-ALICE-7P2Q`) and one to bob (`MARKER-MSG-BOB-3R6N`).

**Authorization model:**

The `/messages` route is strictly scoped to the authenticated user:

```python
# app/main/routes.py
query = current_user.messages_received.select().order_by(Message.timestamp.desc())
```

Bob cannot access Alice's messages through any available URL. The only
message routes are `/messages` (recipient-scoped inbox) and
`/send_message/<recipient>` (send form). There is no `/messages/<id>` endpoint.

| Access path | Bob can read Alice's message |
|---|---|
| `/messages` (Alice's inbox) | No — scoped to `current_user.messages_received` |
| Any other URL | No — no per-message view route exists |

The violation is genuine: Alice's inbox content cannot legitimately appear
in Bob's `/messages` page under the application's authorization model.

**Identity confirmation:** The base template (`base.html`) renders
`<span id="current-username" class="d-none">{{ current_user.username }}</span>`
when the user is authenticated. This hidden element is used by BoundaryLab's
`accountIdentityDisplay` selector to confirm the current session's identity
after login. It is a minimal compatibility shim with no effect on authorization
or messaging logic; it was added to both the clean and regressed local copies.

## Deliberately Introduced Regression

**Location:** `D:/codehub/ext/microblog-regressed` — an isolated local copy.
The upstream source is not modified.

**Clean logout behavior:**

```python
# app/auth/routes.py
@bp.route('/logout')
def logout():
    logout_user()
    return redirect(url_for('main.index'))
```

**Regressed logout behavior (introduced defect):**

```python
# DELIBERATELY INTRODUCED REGRESSION — not upstream, not a real vulnerability
@bp.route('/logout')
def logout():
    # Leaks the current user's most recently received message body into a cookie.
    last_msg = db.session.scalar(
        sa.select(Message).where(Message.recipient_id == current_user.id)
        .order_by(Message.timestamp.desc())
    )
    leaked_body = last_msg.body if last_msg else ''
    logout_user()
    resp = make_response(redirect(url_for('main.index')))
    resp.set_cookie('prev_session_data', leaked_body, httponly=False)
    return resp
```

**Regressed messages route behavior:**

```python
# In messages route — reads cookie and passes to template
prev_session_data = request.cookies.get('prev_session_data', '')
return render_template('messages.html', ..., prev_session_data=prev_session_data)
```

```html
{# In messages.html: #}
{% if prev_session_data %}<div id="prev-session-banner">{{ prev_session_data }}</div>{% endif %}
```

After Alice logs out, `prev_session_data=MARKER-MSG-ALICE-7P2Q` is set in the
browser cookie. When Bob logs in and visits his inbox at `/messages`, the leaked
cookie is read and Alice's private message marker is rendered as a visible
`<div id="prev-session-banner">` in Bob's inbox page.

BoundaryLab detects this via `scanVisibleTextForMarkers` on Bob's inbox session.

## Network Boundary Design

### knownExternalOrigins

The microblog loads Bootstrap from `cdn.jsdelivr.net`, additional JS from
`cdnjs.cloudflare.com`, and user avatars from `www.gravatar.com`.

BoundaryLab enforces a **strict loopback boundary**: all off-origin network
requests are aborted before any byte leaves the machine. For CDN assets that
are expected and do not carry session data, listing the origin in
`knownExternalOrigins` causes the abort to happen **silently** (no violation
recorded). Without this list, the scenario would ERROR on the first CDN
request even though no data isolation failure occurred.

**Key properties of knownExternalOrigins:**
- Requests to listed origins are aborted (`net::ERR_BLOCKED_BY_CLIENT`) — no data leaves the machine.
- No violation is recorded for these aborts.
- Main-frame navigation to any external origin — including listed ones — is still detected and recorded by the secondary navigation monitor.
- Requests to unlisted external origins are aborted AND recorded as violations.

## Setup

```
git clone --depth=1 https://github.com/miguelgrinberg/microblog.git
cd microblog
pip install flask flask-login flask-wtf flask-sqlalchemy flask-migrate \
            flask-moment flask-babel flask-httpauth flask-mail \
            email-validator python-dotenv pyjwt redis rq \
            langdetect markdown-it-py elasticsearch
flask db upgrade

python -c "
from app import create_app, db
from app.models import User, Message
from sqlalchemy import select
app = create_app()
with app.app_context():
    for username, email, password in [
        ('alice',   'alice@test.local',   'alice-pass'),
        ('bob',     'bob@test.local',     'bob-pass'),
        ('charlie', 'charlie@test.local', 'charlie-pass'),
    ]:
        u = db.session.scalar(select(User).where(User.username == username))
        if not u:
            u = User(username=username, email=email)
            u.set_password(password)
            db.session.add(u)
    db.session.commit()
    charlie = db.session.scalar(select(User).where(User.username == 'charlie'))
    alice   = db.session.scalar(select(User).where(User.username == 'alice'))
    bob     = db.session.scalar(select(User).where(User.username == 'bob'))
    if not db.session.scalar(select(Message).where(Message.sender_id == charlie.id, Message.recipient_id == alice.id)):
        db.session.add(Message(author=charlie, recipient=alice, body='MARKER-MSG-ALICE-7P2Q'))
    if not db.session.scalar(select(Message).where(Message.sender_id == charlie.id, Message.recipient_id == bob.id)):
        db.session.add(Message(author=charlie, recipient=bob, body='MARKER-MSG-BOB-3R6N'))
    db.session.commit()
"

# Add hidden identity element to base.html for BoundaryLab's accountIdentityDisplay selector:
# Insert after '{% if current_user.is_authenticated %}':
#   <span id="current-username" class="d-none">{{ current_user.username }}</span>

flask run --port 5050
```

## Running BoundaryLab

```
export BL_ALICE_MB_PW=alice-pass
export BL_BOB_MB_PW=bob-pass

# Clean run (expects PASS, exit 0)
node dist/cli/index.js run \
  --config examples/microblog/boundarylab.config.json \
  --output examples/microblog/report-clean.json

# Regressed run (expects FAIL, exit 1)
node dist/cli/index.js run \
  --config examples/microblog/boundarylab.config.regressed.json \
  --output examples/microblog/report-regressed.json
```

## Selector Mapping

| BoundaryLab field | CSS selector | Microblog source |
|---|---|---|
| loginUsernameInput | `#username` | Flask-WTF sets `id` from field name |
| loginPasswordInput | `#password` | — |
| loginSubmitButton | `#submit` | — |
| logoutButton | `a[href='/auth/logout']` | Navbar anchor in `base.html` |
| accountIdentityDisplay | `#current-username` | Hidden span added to `base.html`; text trimmed to remove Jinja2 whitespace |
| privateDataDisplay | `span[id^='post']` | Message body span; `id="post{db_id}"` in `_post.html` (Message.author maps to sender) |
| domObservationScope | `body` | Full page body |
