Pod::Spec.new do |s|
  s.name           = 'VaultPdf'
  s.version        = '1.0.0'
  s.summary        = 'Keepora native PDF inspection, in-memory unlock, text extraction, and rasterization via PDFKit'
  s.homepage       = 'https://github.com/priyankaG210/project1'
  s.license        = 'MIT'
  s.author         = 'Keepora'
  s.platforms      = { :ios => '16.0' }
  s.source         = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files   = '**/*.{h,m,swift}'
  s.frameworks     = 'PDFKit', 'UIKit'
end
