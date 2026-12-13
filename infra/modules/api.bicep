param location string
param envName string
param containerAppName string
param acrName string
param acrLoginServer string
param apiImage string
param minReplicas int = 0
param corsOrigin string
param storageAccountName string
param cosmosEndpoint string
param workspaceName string
param workspaceCustomerId string
param appInsightsName string
param entraAuthority string = ''
param entraClientId string = ''
param entraAudience string = ''

resource logAnalytics 'Microsoft.OperationalInsights/workspaces@2023-09-01' existing = {
  name: workspaceName
}

resource appInsights 'Microsoft.Insights/components@2020-02-02' existing = {
  name: appInsightsName
}

resource acr 'Microsoft.ContainerRegistry/registries@2023-07-01' existing = {
  name: acrName
}

resource managedEnv 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: envName
  location: location
  properties: {
    workloadProfiles: [
      {
        name: 'Consumption'
        workloadProfileType: 'Consumption'
      }
    ]
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: workspaceCustomerId
        sharedKey: logAnalytics.listKeys().primarySharedKey
      }
    }
  }
}

resource apiApp 'Microsoft.App/containerApps@2024-03-01' = {
  name: containerAppName
  location: location
  identity: {
    type: 'SystemAssigned'
  }
  properties: {
    managedEnvironmentId: managedEnv.id
    workloadProfileName: 'Consumption'
    configuration: {
      ingress: {
        external: true
        targetPort: 3001
        transport: 'http'
      }
      registries: [
        {
          server: acrLoginServer
          username: acr.listCredentials().username
          passwordSecretRef: 'acr-password'
        }
      ]
      secrets: [
        {
          name: 'acr-password'
          value: acr.listCredentials().passwords[0].value
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'api'
          image: apiImage
          resources: {
            cpu: json('0.25')
            memory: '0.5Gi'
          }
          env: [
            { name: 'PORT', value: '3001' }
            { name: 'PACELENS_STORAGE', value: 'azure' }
            {
              name: 'PACELENS_AUTH'
              value: !empty(entraAuthority) && !empty(entraClientId) ? 'entra' : 'none'
            }
            { name: 'ENTRA_AUTHORITY', value: entraAuthority }
            { name: 'ENTRA_CLIENT_ID', value: entraClientId }
            {
              name: 'ENTRA_AUDIENCE'
              value: !empty(entraAudience) ? entraAudience : entraClientId
            }
            { name: 'CORS_ORIGIN', value: corsOrigin }
            { name: 'AZURE_STORAGE_ACCOUNT_NAME', value: storageAccountName }
            { name: 'COSMOS_ENDPOINT', value: cosmosEndpoint }
            { name: 'COSMOS_DATABASE', value: 'pacelens' }
            { name: 'COSMOS_CONTAINER', value: 'sessions' }
            {
              name: 'APPLICATIONINSIGHTS_CONNECTION_STRING'
              value: appInsights.properties.ConnectionString
            }
          ]
        }
      ]
      scale: {
        minReplicas: minReplicas
        maxReplicas: 2
      }
    }
  }
}

output containerAppId string = apiApp.id
output containerAppName string = apiApp.name
output principalId string = apiApp.identity.principalId
output fqdn string = apiApp.properties.configuration.ingress.fqdn
output apiUrl string = 'https://${apiApp.properties.configuration.ingress.fqdn}'
