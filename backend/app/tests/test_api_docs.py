"""Dokumentace API (Swagger, ReDoc, OpenAPI schéma) není veřejná.

Na produkci by komukoli ukázala úplnou mapu API včetně administrace a
časomíry. Web ani žádný nástroj ji nepoužívá, proto je vypnutá úplně.
"""

import pytest


@pytest.mark.parametrize("path", ["/docs", "/redoc", "/openapi.json", "/docs/oauth2-redirect"])
def test_api_docs_are_not_served(client, path):
    assert client.get(path).status_code == 404
