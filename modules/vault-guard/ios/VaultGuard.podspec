Pod::Spec.new do |s|
  s.name           = 'VaultGuard'
  s.version        = '1.0.0'
  s.summary        = 'Keeps the private photo vault out of backups, encrypted and hidden'
  s.license        = 'MIT'
  s.author         = 'Otterly Fit'
  s.homepage       = 'https://otterlyfit.emmanbuilds.com'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.{h,m,swift}'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES'
  }
end
