"""Small SQL helpers shared by routers."""


def sanitize_like(value: str) -> str:
    """Escape LIKE/ILIKE wildcards (and the escape character itself) so user
    search text matches literally. Postgres's default LIKE escape is backslash."""
    return value.replace("\\", "\\\\").replace("%", r"\%").replace("_", r"\_")
