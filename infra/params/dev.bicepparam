using '../main.bicep'

param envName = 'dev'
param location = 'eastasia'
param apiMinReplicas = 0
param webOrigins = [
  'http://localhost:5173'
  'http://localhost:4173'
]
