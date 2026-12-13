targetScope = 'resourceGroup'

@allowed(['dev', 'prod'])
param envName string = 'dev'

param location string = resourceGroup().location
param cosmosLocation string = location
param webOrigins array = [
  'http://localhost:5173'
  'http://localhost:4173'
]
param apiMinReplicas int = 0
param apiImage string = 'mcr.microsoft.com/azuredocs/containerapps-helloworld:latest'
param deployEventGridSubscription bool = false
param entraAuthority string = ''
param entraClientId string = ''
param entraAudience string = ''

var suffix = take(uniqueString(resourceGroup().id, envName), 8)
var storageName = 'stpl${envName}${suffix}'
var acrName = 'acrpl${envName}${suffix}'
var cosmosName = 'cosmos-pl-${envName}-${suffix}'
var kvName = 'kv-pl-${envName}-${suffix}'
var lawName = 'law-pl-${envName}-${suffix}'
var appInsightsName = 'appi-pl-${envName}-${suffix}'
var caeName = 'cae-pl-${envName}'
var apiAppName = 'ca-pl-${envName}-api'
var funcPlanName = 'asp-pl-${envName}-func'
var funcAppName = 'func-pl-${envName}-${suffix}'
var egTopicName = 'eg-pl-${envName}-storage'
var egSubName = 'sub-pl-${envName}-telemetry'
var corsHeaderValue = join(webOrigins, ',')

module monitoring 'modules/monitoring.bicep' = {
  name: 'monitoring-${envName}'
  params: {
    location: location
    workspaceName: lawName
    appInsightsName: appInsightsName
  }
}

module storage 'modules/storage.bicep' = {
  name: 'storage-${envName}'
  params: {
    location: location
    storageAccountName: storageName
    corsOrigins: webOrigins
  }
}

module cosmos 'modules/cosmos.bicep' = {
  name: 'cosmos-${envName}'
  params: {
    location: cosmosLocation
    accountName: cosmosName
  }
}

module keyVault 'modules/keyvault.bicep' = {
  name: 'keyvault-${envName}'
  params: {
    location: location
    keyVaultName: kvName
  }
}

module acr 'modules/acr.bicep' = {
  name: 'acr-${envName}'
  params: {
    location: location
    registryName: acrName
  }
}

module api 'modules/api.bicep' = {
  name: 'api-${envName}'
  params: {
    location: location
    envName: caeName
    containerAppName: apiAppName
    acrName: acr.outputs.registryName
    acrLoginServer: acr.outputs.loginServer
    apiImage: apiImage
    minReplicas: apiMinReplicas
    corsOrigin: corsHeaderValue
    storageAccountName: storage.outputs.storageAccountName
    cosmosEndpoint: cosmos.outputs.cosmosEndpoint
    workspaceName: monitoring.outputs.workspaceName
    workspaceCustomerId: monitoring.outputs.workspaceCustomerId
    appInsightsName: appInsightsName
    entraAuthority: entraAuthority
    entraClientId: entraClientId
    entraAudience: entraAudience
  }
}

module functions 'modules/functions.bicep' = {
  name: 'functions-${envName}'
  params: {
    location: location
    planName: funcPlanName
    functionAppName: funcAppName
    storageAccountName: storage.outputs.storageAccountName
    cosmosEndpoint: cosmos.outputs.cosmosEndpoint
    appInsightsConnectionString: monitoring.outputs.appInsightsConnectionString
  }
}

module rbac 'modules/rbac.bicep' = {
  name: 'rbac-${envName}'
  params: {
    storageAccountName: storage.outputs.storageAccountName
    cosmosAccountName: cosmos.outputs.cosmosAccountName
    apiPrincipalId: api.outputs.principalId
    functionPrincipalId: functions.outputs.principalId
  }
}

module eventGrid 'modules/eventgrid.bicep' = {
  name: 'eventgrid-${envName}'
  dependsOn: [
    rbac
  ]
  params: {
    location: location
    systemTopicName: egTopicName
    subscriptionName: egSubName
    storageAccountId: storage.outputs.storageAccountId
    functionAppId: functions.outputs.functionAppId
    deploySubscription: deployEventGridSubscription
  }
}

output location string = location
output storageAccountId string = storage.outputs.storageAccountId
output storageAccountName string = storage.outputs.storageAccountName
output cosmosEndpoint string = cosmos.outputs.cosmosEndpoint
output keyVaultUri string = keyVault.outputs.keyVaultUri
output acrName string = acr.outputs.registryName
output acrLoginServer string = acr.outputs.loginServer
output apiAppName string = api.outputs.containerAppName
output apiUrl string = api.outputs.apiUrl
output caeName string = caeName
output workspaceName string = monitoring.outputs.workspaceName
output workspaceCustomerId string = monitoring.outputs.workspaceCustomerId
output appInsightsName string = appInsightsName
output functionAppId string = functions.outputs.functionAppId
output functionAppName string = functions.outputs.functionAppName
output egTopicName string = egTopicName
output egSubName string = egSubName
