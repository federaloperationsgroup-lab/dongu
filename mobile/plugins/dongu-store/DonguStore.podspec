require 'json'
package = JSON.parse(File.read(File.join(__dir__, 'package.json')))
Pod::Spec.new do |s|
  s.name = 'DonguStore'
  s.version = package['version']
  s.summary = 'Döngü mağaza eklentisi (App Store, StoreKit 2)'
  s.license = { :type => 'Proprietary', :text => 'Orvunda Games' }
  s.homepage = 'https://dongu.app'
  s.author = package['author']
  s.source = { :path => '.' }
  s.source_files = 'ios/Sources/**/*.swift'
  s.ios.deployment_target = '15.0'
  s.dependency 'Capacitor'
  s.frameworks = 'StoreKit'
  s.swift_version = '5.1'
end
