"""Zakládání účtů (/api/admin/auth/register) smí jen přihlášený správce.

Endpoint je na veřejné adrese; ochranu drží jen require_role("admin").
Kdyby zmizela, mohl by si kdokoli založit účet správce - tyto testy to hlídají.
"""

from app import models
from app.tests.conftest import TEST_PASSWORD


def _new_account(role: str) -> dict:
    return {
        "email": f"novy-{role}@example.com",
        "password": TEST_PASSWORD,
        "full_name": f"Nový {role}",
        "is_active": True,
        "role": role,
    }


def test_anonymous_cannot_register_an_account(client, db):
    response = client.post("/api/admin/auth/register", json=_new_account("admin"))

    assert response.status_code == 403
    assert db.query(models.AdminUser).count() == 0


def test_invalid_token_cannot_register_an_account(client, db):
    response = client.post(
        "/api/admin/auth/register",
        json=_new_account("admin"),
        headers={"Authorization": "Bearer neplatny-token"},
    )

    assert response.status_code == 401
    assert db.query(models.AdminUser).count() == 0


def test_timekeeper_cannot_register_an_account(client, db, timekeeper_headers):
    response = client.post(
        "/api/admin/auth/register", json=_new_account("admin"), headers=timekeeper_headers
    )

    assert response.status_code == 403
    assert db.query(models.AdminUser).filter_by(role="admin").count() == 0


def test_admin_registers_an_admin_who_can_log_in(client, admin_headers):
    account = _new_account("admin")

    response = client.post("/api/admin/auth/register", json=account, headers=admin_headers)

    assert response.status_code == 200, response.text
    assert response.json()["role"] == "admin"
    login = client.post(
        "/api/admin/auth/login",
        json={"email": account["email"], "password": account["password"]},
    )
    assert login.status_code == 200, login.text


def test_admin_registers_a_timekeeper(client, admin_headers):
    response = client.post(
        "/api/admin/auth/register", json=_new_account("timekeeper"), headers=admin_headers
    )

    assert response.status_code == 200, response.text
    assert response.json()["role"] == "timekeeper"
