{{- define "forge-ui.name" -}}
{{- .Values.nameOverride | default .Chart.Name | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
The name of every resource of the release. The release name alone when it already contains the
chart name, so a release called "forge-ui" is not named "forge-ui-forge-ui".
*/}}
{{- define "forge-ui.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := include "forge-ui.name" . }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{/* The port nginx listens on: "listen" in docker/default.conf.template. */}}
{{- define "forge-ui.containerPort" -}}
8080
{{- end }}

{{- define "forge-ui.image" -}}
{{ .Values.image.repository }}:{{ .Values.image.tag | default .Chart.AppVersion }}
{{- end }}

{{- define "forge-ui.labels" -}}
{{ include "forge-ui.selectorLabels" . }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/* The labels the Deployment and the Service select pods by. They must not change between upgrades. */}}
{{- define "forge-ui.selectorLabels" -}}
app.kubernetes.io/name: {{ include "forge-ui.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{- define "forge-ui.serviceAccountName" -}}
{{- if .Values.serviceAccount.create }}
{{- .Values.serviceAccount.name | default (include "forge-ui.fullname" .) }}
{{- else }}
{{- required "serviceAccount.name is required when serviceAccount.create is false" .Values.serviceAccount.name }}
{{- end }}
{{- end }}

{{/*
Forge's address as nginx reads it: without any slash at the end, because the nginx config adds
its own, and with two forge would get paths that start with "//". Refused when it is not one
http(s) address, since nginx would not start with it.
*/}}
{{- define "forge-ui.forgeApiUrl" -}}
{{- $given := required "forgeApi.url is required: forge's address as seen from the release's namespace, for example http://forge:3000. Forge is a prerequisite; this chart does not install it" .Values.forgeApi.url | toString }}
{{- $url := regexReplaceAll "/+$" $given "" }}
{{- if not (regexMatch "^https?://[^/\\s;]+[^\\s;]*$" $url) }}
{{- fail (printf "forgeApi.url must be one http:// or https:// address, such as http://forge:3000, got: %s" $url) }}
{{- end }}
{{- $url }}
{{- end }}

{{/*
The company as nginx writes it into the page. Refused with a character that would break nginx's
config or the page, such as a quote or a "$".
*/}}
{{- define "forge-ui.companyName" -}}
{{- $name := .Values.companyName | default "" | toString | trim }}
{{- if not (regexMatch "^[\\p{L}\\p{M}\\p{N} ._-]*$" $name) }}
{{- fail (printf "companyName may have only letters, digits, spaces and . _ -, got: %s" $name) }}
{{- end }}
{{- $name }}
{{- end }}

{{/*
Kubernetes must not kill the pod before its shutdown is over: the delay, then the time nginx
gets to finish the open requests.
*/}}
{{- define "forge-ui.terminationGracePeriodSeconds" -}}
{{- add (int64 .Values.shutdown.delaySeconds) (int64 .Values.shutdown.timeoutSeconds) }}
{{- end }}
