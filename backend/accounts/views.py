import json

from django.http import HttpResponse
from django.utils import timezone
from rest_framework import generics, status
from rest_framework.decorators import api_view, parser_classes, permission_classes, throttle_classes
from rest_framework.parsers import JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from planner.services import log_activity

from . import backup
from .serializers import ChangePasswordSerializer, MeSerializer, RegisterSerializer, SettingsSerializer


class RegisterThrottle(AnonRateThrottle):
    rate = "10/hour"


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([RegisterThrottle])
def register(request):
    ser = RegisterSerializer(data=request.data)
    ser.is_valid(raise_exception=True)
    user = ser.save()
    from rest_framework_simplejwt.tokens import RefreshToken
    refresh = RefreshToken.for_user(user)
    log_activity(user, "created", "account", "Welcome to LIFE OS — account created")
    return Response({"access": str(refresh.access_token), "refresh": str(refresh), "user": MeSerializer(user).data}, status=status.HTTP_201_CREATED)


class MeView(generics.RetrieveUpdateAPIView):
    serializer_class = MeSerializer

    def get_object(self):
        return self.request.user


class SettingsView(generics.RetrieveUpdateAPIView):
    serializer_class = SettingsSerializer

    def get_object(self):
        return self.request.user.settings

    def perform_update(self, serializer):
        overrides = serializer.validated_data.get("ai_permission_overrides")
        if overrides is not None:
            from aria.tools import REGISTRY
            clean = {k: int(v) for k, v in overrides.items() if k in REGISTRY and str(v) in ("1", "2")}
            serializer.validated_data["ai_permission_overrides"] = clean
        serializer.save()


@api_view(["POST"])
def change_password(request):
    ser = ChangePasswordSerializer(data=request.data, context={"request": request})
    ser.is_valid(raise_exception=True)
    request.user.set_password(ser.validated_data["new_password"])
    request.user.save()
    log_activity(request.user, "updated", "account", "Password changed")
    return Response({"detail": "Password updated."})


@api_view(["GET"])
def export_data(request):
    resp = HttpResponse(backup.export_json_bytes(request.user), content_type="application/json")
    resp["Content-Disposition"] = f'attachment; filename="lifeos-backup-{timezone.localdate()}.json"'
    log_activity(request.user, "exported", "account", "Exported full data backup")
    return resp


@api_view(["POST"])
@parser_classes([MultiPartParser, JSONParser])
def import_data(request):
    f = request.FILES.get("file")
    try:
        payload = json.load(f) if f else request.data
    except (ValueError, UnicodeDecodeError):
        return Response({"detail": "Invalid JSON file."}, status=400)
    if request.data.get("confirm") not in ("true", True, "1"):
        return Response({"detail": "Restoring replaces all your current data. Send confirm=true to proceed."}, status=400)
    try:
        counts = backup.restore_user_data(request.user, payload, replace=True)
    except ValueError as e:
        return Response({"detail": str(e)}, status=400)
    log_activity(request.user, "restored", "account", "Restored data from backup")
    return Response({"restored": counts})


@api_view(["POST"])
def delete_account(request):
    if not request.user.check_password(request.data.get("password", "")):
        return Response({"detail": "Incorrect password."}, status=400)
    request.user.delete()
    return Response(status=204)
