from django.contrib import admin
from django.urls import include, path

from homepage import views

urlpatterns = [
    path("accounts/", include("django.contrib.auth.urls")),
    path("admin/", admin.site.urls),
    path("homepage/", views.home, name="legacy_home"),
    path("", include("homepage.urls")),
]

admin.site.site_header = "HDE-TRON administration"
admin.site.site_title = "HDE-TRON"
