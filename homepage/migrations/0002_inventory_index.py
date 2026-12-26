from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("homepage", "0001_initial")]

    operations = [
        migrations.AlterField(
            model_name="serialrecord",
            name="worker_name",
            field=models.CharField(max_length=150),
        ),
        migrations.AlterModelOptions(
            name="serialrecord",
            options={"ordering": ("-processed_at", "-pk")},
        ),
        migrations.AddIndex(
            model_name="serialrecord",
            index=models.Index(fields=["uploader", "-processed_at", "-id"], name="serial_uploader_date_idx"),
        ),
    ]
