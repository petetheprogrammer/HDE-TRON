from django.contrib.auth.views import LoginView

index = LoginView.as_view(template_name="registration/login.html")
