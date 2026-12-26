from django import forms

from .models import SerialRecord


class SerialRecordForm(forms.ModelForm):
    class Meta:
        model = SerialRecord
        fields = ["serial_number"]
        labels = {"serial_number": "Serial number"}
        widgets = {
            "serial_number": forms.TextInput(
                attrs={
                    "placeholder": "e.g. HDT-84027",
                    "autocomplete": "off",
                    "autocapitalize": "none",
                    "spellcheck": "false",
                    "aria-describedby": "serial-help",
                }
            )
        }
