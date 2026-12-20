from django.apps import AppConfig


class AriaConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "aria"

    def ready(self):
        from . import agent  # noqa: F401  (registers the agent-only submit_plan tool)
