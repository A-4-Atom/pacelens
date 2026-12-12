using '../main.bicep'

param envName = 'prod'
param location = 'indiasouthcentral'
param apiMinReplicas = 0
param webOrigins = [
  'https://ashy-forest-0d942c800.8.azurestaticapps.net'
]
