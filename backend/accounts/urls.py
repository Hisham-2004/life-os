from django.urls import path
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from . import views

urlpatterns = [
    path("register/", views.register),
    path("login/", TokenObtainPairView.as_view()),
    path("refresh/", TokenRefreshView.as_view()),
    path("me/", views.MeView.as_view()),
    path("settings/", views.SettingsView.as_view()),
    path("password/", views.change_password),
    path("export/", views.export_data),
    path("import/", views.import_data),
    path("delete/", views.delete_account),
]
