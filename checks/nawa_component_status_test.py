"""Actual local NAWA ASGI component with disposable synthetic test state.

Run only with NAWA's source on PYTHONPATH. No running service is contacted.
"""
import pytest
from fastapi.testclient import TestClient
from uae_ai.core.config import Settings
from uae_ai.db import User
from uae_ai.main import create_app


@pytest.fixture
def app(tmp_path):
    return create_app(Settings(app_env="test", database_url=f"sqlite:///{tmp_path}/test.db", data_dir=tmp_path, seed_demo=True, auth_mode="demo"))


def login(client, tenant):
    response = client.post('/auth/demo', json={'role': 'analyst', 'tenant': tenant})
    assert response.status_code == 200
    return response.json()['user']


def test_native_case_read_and_tenant_denial(app):
    with TestClient(app) as client:
        assert client.get('/api/v1/cases/operations-case-1').status_code == 401
        login(client, 'operations')
        allowed = client.get('/api/v1/cases/operations-case-1')
        assert allowed.status_code == 200
        body = allowed.json()
        assert body['id'] == 'operations-case-1'
        assert isinstance(body['status'], str)
        # This local endpoint is not a minimal status-only or tenant-identified response.
        assert 'tenant_id' not in body
        assert 'quotes' in body
        login(client, 'research')
        assert client.get('/api/v1/cases/operations-case-1').status_code == 404


def test_native_case_read_rejects_revoked_user(app):
    with TestClient(app) as client:
        user = login(client, 'operations')
        assert client.get('/api/v1/cases/operations-case-1').status_code == 200
        with app.state.session_factory() as db:
            db.get(User, user['id']).active = False
            db.commit()
        assert client.get('/api/v1/cases/operations-case-1').status_code == 401


def test_same_tenant_demo_roles_can_read_seed_case(app):
    # Observation, not a statement that these roles should or should not have access.
    with TestClient(app) as client:
        for role in ('analyst', 'reviewer', 'auditor', 'requester'):
            response = client.post('/auth/demo', json={'role': role, 'tenant': 'operations'})
            assert response.status_code == 200
            assert client.get('/api/v1/cases/operations-case-1').status_code == 200
