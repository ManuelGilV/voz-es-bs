Pod::Spec.new do |spec|
  spec.name                 = 'onnxruntime-c'
  spec.version              = '1.30.0'
  spec.summary              = 'ONNX Runtime C/C++ pod from the Microsoft NuGet package.'
  spec.homepage             = 'https://github.com/microsoft/onnxruntime'
  spec.license              = { :type => 'MIT', :file => 'LICENSE' }
  spec.authors              = { 'ONNX Runtime' => 'onnxruntime@microsoft.com' }
  spec.source               = { :git => 'https://github.com/microsoft/onnxruntime.git', :tag => 'rel-1.30.0' }

  spec.platform             = :ios, '15.1'
  spec.static_framework     = true
  spec.vendored_frameworks  = 'onnxruntime.xcframework'
  spec.source_files         = 'Headers/*.h'
  spec.preserve_paths       = 'LICENSE'
  spec.weak_frameworks      = 'CoreML'
  spec.frameworks           = 'CoreFoundation', 'Foundation', 'Network', 'Security', 'SystemConfiguration', 'UIKit'
  spec.libraries            = 'c++'
  spec.pod_target_xcconfig  = {
    'OTHER_CPLUSPLUSFLAGS' => '-fvisibility=hidden -fvisibility-inlines-hidden',
  }
end
