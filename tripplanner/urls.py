from django.urls import path, re_path

from .views import health, index, plan

urlpatterns = [
    path("", index),
    re_path(r"^api/health/?$", health),
    re_path(r"^api/plan/?$", plan),
]
