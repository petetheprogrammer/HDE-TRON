from django.conf import settings
from django.db import models


class SerialRecord(models.Model):
    serial_number = models.CharField(max_length=100)
    worker_name = models.CharField(max_length=150)
    uploader = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="uploads",
    )
    processed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-processed_at", "-pk")
        indexes = [
            models.Index(fields=["uploader", "-processed_at", "-id"], name="serial_uploader_date_idx"),
        ]

    def __str__(self):
        return f"{self.serial_number} by {self.worker_name}"
