from django.contrib import admin

from . import models as m

for model in [m.Conversation, m.Message, m.UserMemory, m.AIAgentJob, m.AgentExecutionStep, m.ApprovalRequest, m.AIActionLog, m.ExternalIntegration]:
    admin.site.register(model)
